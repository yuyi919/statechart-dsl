import { describe, expect, it } from "vite-plus/test"
import {
  applySubstToPredicate,
  applySubstToTerm,
  atom,
  bool,
  compound,
  createFactBase,
  createReasonerEngine,
  emptySubst,
  num,
  occursIn,
  pred,
  resolveTerm,
  unifyPredicates,
  unifyTerms,
  v,
  type Rule,
  type Substitution,
} from "../src/index.ts"

describe("term builders and immutability", () => {
  it("builds frozen AST nodes and normalizes -0 to 0", () => {
    const nested = compound("pair", atom("a"), num(-0), bool(true))
    const p = pred("state", v("x"), nested)

    expect(Object.isFrozen(nested)).toBe(true)
    expect(Object.isFrozen(nested.args)).toBe(true)
    expect(Object.isFrozen(p)).toBe(true)
    expect(Object.isFrozen(p.args)).toBe(true)
    expect(nested.args[1]).toEqual({ kind: "number", value: 0 })
    expect(Object.is((nested.args[1] as { value: number }).value, 0)).toBe(true)
  })
})

describe("substitution and unification", () => {
  it("resolves variable chains and leaves original substitution immutable", () => {
    const s1 = unifyTerms(v("x"), v("y"))
    expect(s1).not.toBeNull()
    const s2 = unifyTerms(v("y"), atom("alice"), s1!)
    expect(s2).not.toBeNull()

    expect(emptySubst.size).toBe(0)
    expect(s1!.get("y")).toBeUndefined()
    expect(resolveTerm(v("x"), s2!)).toEqual(atom("alice"))
    expect(applySubstToTerm(compound("likes", v("x"), v("z")), s2!)).toEqual(
      compound("likes", atom("alice"), v("z")),
    )
    expect(applySubstToPredicate(pred("knows", v("x"), v("y")), s2!)).toEqual(
      pred("knows", atom("alice"), atom("alice")),
    )
  })

  it("handles primitive equality, self-unification, and structural mismatches", () => {
    expect(unifyTerms(v("x"), v("x"))).toBe(emptySubst)
    expect(unifyTerms(num(0), num(-0))).toBe(emptySubst)
    expect(unifyTerms(num(Number.NaN), num(Number.NaN))).toBe(emptySubst)
    expect(unifyTerms(bool(true), bool(true))).toBe(emptySubst)
    expect(unifyTerms(atom("1"), num(1))).toBeNull()
    expect(unifyTerms(compound("f", atom("a")), compound("g", atom("a")))).toBeNull()
    expect(unifyTerms(compound("f", atom("a")), compound("f", atom("a"), atom("b")))).toBeNull()
    expect(unifyPredicates(pred("p", atom("a")), pred("q", atom("a")))).toBeNull()
    expect(unifyPredicates(pred("p", atom("a")), pred("p", atom("a"), atom("b")))).toBeNull()
  })

  it("enforces occursCheck by default and guards cyclic substitutions", () => {
    const selfCompound = compound("f", v("x"))
    expect(occursIn("x", selfCompound, emptySubst)).toBe(true)
    expect(unifyTerms(v("x"), selfCompound)).toBeNull()

    const unchecked = unifyTerms(v("x"), selfCompound, emptySubst, { occursCheck: false })
    expect(unchecked).not.toBeNull()
    expect(applySubstToTerm(v("x"), unchecked!)).toEqual(compound("f", v("x")))
    expect(occursIn("z", v("x"), unchecked!)).toBe(false)

    const varCycle: Substitution = new Map([
      ["x", v("y")],
      ["y", v("x")],
    ])
    expect(resolveTerm(v("x"), varCycle)).toEqual(v("x"))
    expect(occursIn("z", v("x"), varCycle)).toBe(false)
  })
})

describe("FactBase", () => {
  it("indexes by name/arity without slash collisions and isolates external mutation", () => {
    const facts = createFactBase()
    const mutableArgs = [atom("alice")]
    const p1 = { name: "a/b", args: mutableArgs }
    const e1 = facts.assert(
      p1,
      { kind: "base", origin: "input" },
      { confidence: 0.9, tags: ["t1"] },
    )
    mutableArgs.push(atom("mutated"))

    expect(e1.predicate.args).toHaveLength(1)
    expect(facts.lookup("a/b", 1)).toEqual([e1])
    expect(facts.lookup("a", 2)).toEqual([])
    expect(facts.has(pred("a/b", atom("alice")))).toBe(true)
    expect(facts.has(pred("a/b", atom("alice"), atom("mutated")))).toBe(false)
    expect(Object.isFrozen(facts.lookup("a/b", 1))).toBe(true)
    expect(Object.isFrozen(facts.all())).toBe(true)
  })

  it("distinguishes structural keys and handles duplicate assertions plus dependents", () => {
    const facts = createFactBase()
    const f1 = facts.assert(pred("val", atom("1")))
    const f2 = facts.assert(pred("val", atom("1")))
    facts.assert(pred("val", num(1)))
    facts.assert(pred("pair", atom("a,b")))
    facts.assert(pred("pair", atom("a"), atom("b")))

    expect(facts.has(pred("val", atom("1")))).toBe(true)
    expect(facts.has(pred("val", num(1)))).toBe(true)
    expect(facts.has(pred("pair", atom("a,b")))).toBe(true)
    expect(facts.has(pred("pair", atom("a"), atom("b")))).toBe(true)

    const d1 = facts.assert(pred("derived", atom("x")), {
      kind: "derived",
      ruleId: "r1",
      supportIds: [f1.id],
    })
    expect(facts.getDependents(f1.id)).toEqual([d1.id])

    expect(facts.retract(f1.id)).toBe(true)
    expect(facts.retract(f1.id)).toBe(false)
    // Duplicate entry f2 keeps structural has() true.
    expect(facts.has(pred("val", atom("1")))).toBe(true)
    // V1 retract removes only f1, keeping downstream dependent link visible.
    expect(facts.getDependents(f1.id)).toEqual([d1.id])

    expect(facts.retract(d1.id)).toBe(true)
    expect(facts.getDependents(f1.id)).toEqual([])
    expect(facts.retract(f2.id)).toBe(true)
    expect(facts.has(pred("val", atom("1")))).toBe(false)
  })
})

describe("ReasonerEngine", () => {
  it("evaluates the OCC multi-hop appraisal example and emits JSON-serializable proof trace", () => {
    const rule: Rule = {
      id: "occ-negative-appraisal",
      label: "Goal-blocking event triggers distress",
      head: pred("appraise", v("x"), v("e"), atom("distress")),
      body: [
        pred("harms", v("e"), v("x")),
        pred("values", v("x"), v("g")),
        pred("threatens", v("e"), v("g")),
      ],
    }

    const engine = createReasonerEngine([rule])
    const harmsFact = engine.facts.assert(pred("harms", atom("e1"), atom("alice")))
    const valuesFact = engine.facts.assert(pred("values", atom("alice"), atom("goal_safety")))
    const threatensFact = engine.facts.assert(pred("threatens", atom("e1"), atom("goal_safety")))

    const result = engine.query(pred("appraise", atom("alice"), atom("e1"), v("emotion")))
    expect(result.truncated).toBe(false)
    expect(result.solutions).toHaveLength(1)

    const solution = result.solutions[0]!
    expect(solution.bindings.get("emotion")).toEqual(atom("distress"))
    expect(solution.resolvedGoal).toEqual(
      pred("appraise", atom("alice"), atom("e1"), atom("distress")),
    )
    expect(solution.steps).toBeLessThanOrEqual(result.totalSteps)

    expect(solution.proof.kind).toBe("rule")
    if (solution.proof.kind === "rule") {
      expect(solution.proof.ruleId).toBe("occ-negative-appraisal")
      expect(solution.proof.ruleLabel).toBe("Goal-blocking event triggers distress")
      expect(solution.proof.bindings).toEqual({
        x: atom("alice"),
        e: atom("e1"),
        g: atom("goal_safety"),
      })
      expect(solution.proof.premises.map((p) => (p.kind === "fact" ? p.factId : ""))).toEqual([
        harmsFact.id,
        valuesFact.id,
        threatensFact.id,
      ])
    }

    expect(JSON.parse(JSON.stringify(solution.proof))).toEqual(solution.proof)
  })

  it("orders rules by priority descending and insertion order, and supports replace/remove", () => {
    const engine = createReasonerEngine([
      { id: "r-low", head: pred("pick", atom("low")), body: [], priority: 1 },
      { id: "r-high-1", head: pred("pick", atom("high1")), body: [], priority: 10 },
      { id: "r-high-2", head: pred("pick", atom("high2")), body: [], priority: 10 },
    ])

    expect(engine.getRules().map((r) => r.id)).toEqual(["r-high-1", "r-high-2", "r-low"])
    const before = engine.query(pred("pick", v("x")))
    expect(before.solutions.map((s) => s.bindings.get("x"))).toEqual([
      atom("high1"),
      atom("high2"),
      atom("low"),
    ])

    engine.addRule({ id: "r-low", head: pred("pick", atom("promoted")), body: [], priority: 20 })
    expect(engine.getRules().map((r) => r.id)).toEqual(["r-low", "r-high-1", "r-high-2"])
    expect(engine.removeRule("r-high-1")).toBe(true)
    expect(engine.removeRule("r-missing")).toBe(false)
    expect(engine.getRules().map((r) => r.id)).toEqual(["r-low", "r-high-2"])
  })

  it("handles recursive rules with standardization apart even when query collides with rename prefix", () => {
    const engine = createReasonerEngine([
      {
        id: "anc-base",
        head: pred("ancestor", v("x"), v("y")),
        body: [pred("parent", v("x"), v("y"))],
      },
      {
        id: "anc-step",
        head: pred("ancestor", v("x"), v("y")),
        body: [pred("parent", v("x"), v("z")), pred("ancestor", v("z"), v("y"))],
      },
    ])

    engine.facts.assert(pred("parent", atom("alice"), atom("bob")))
    engine.facts.assert(pred("parent", atom("bob"), atom("carol")))
    engine.facts.assert(pred("parent", atom("carol"), atom("dave")))

    const result = engine.query(pred("ancestor", atom("alice"), v("__r1_x")))
    expect(result.truncated).toBe(false)
    expect(result.solutions.map((s) => s.bindings.get("__r1_x"))).toEqual([
      atom("bob"),
      atom("carol"),
      atom("dave"),
    ])
  })

  it("truncates safely on maxSteps and maxDepth, and does not truncate on maxSolutions", () => {
    const engine = createReasonerEngine([
      {
        id: "loop",
        head: pred("inf", v("x")),
        body: [pred("inf", compound("s", v("x")))],
      },
    ])

    const bySteps = engine.query(pred("inf", atom("zero")), { maxSteps: 10, maxDepth: 100 })
    expect(bySteps.solutions).toEqual([])
    expect(bySteps.totalSteps).toBe(10)
    expect(bySteps.truncated).toBe(true)

    const byDepth = engine.query(pred("inf", atom("zero")), { maxSteps: 100, maxDepth: 3 })
    expect(byDepth.solutions).toEqual([])
    expect(byDepth.truncated).toBe(true)

    const emptyKb = createReasonerEngine()
    expect(emptyKb.query(pred("p", v("x")), { maxSteps: 0 })).toEqual({
      solutions: [],
      totalSteps: 0,
      stopReason: "exhausted",
      truncated: false,
    })

    const multi = createReasonerEngine()
    multi.facts.assert(pred("item", atom("a")))
    multi.facts.assert(pred("item", atom("b")))
    multi.facts.assert(pred("item", atom("c")))
    const capped = multi.query(pred("item", v("x")), { maxSolutions: 2 })
    expect(capped.solutions).toHaveLength(2)
    expect(capped.truncated).toBe(false)

    expect(multi.query(pred("item", v("x")), { maxSolutions: 0 })).toEqual({
      solutions: [],
      totalSteps: 0,
      stopReason: "maxSolutions",
      truncated: false,
    })

    multi.addRule({ id: "r1", head: pred("derived", v("x")), body: [pred("item", v("x"))] })
    const depthZeroFact = multi.query(pred("item", v("x")), { maxDepth: 0 })
    expect(depthZeroFact.solutions).toHaveLength(3)
    expect(depthZeroFact.truncated).toBe(false)

    const depthZeroRule = multi.query(pred("derived", v("x")), { maxDepth: 0 })
    expect(depthZeroRule.solutions).toHaveLength(0)
    expect(depthZeroRule.truncated).toBe(true)
  })

  it("omits unbound internal rule variables from proof bindings and avoids __proto__ pollution", () => {
    const engine = createReasonerEngine([
      {
        id: "r-unbound",
        head: pred("ok", v("x")),
        body: [pred("seed", v("x"), v("unused"))],
      },
      {
        id: "r-proto",
        head: pred("protoTest", v("__proto__")),
        body: [pred("tag", v("__proto__"))],
      },
    ])
    engine.facts.assert(pred("seed", atom("a"), atom("b")))
    engine.facts.assert(pred("tag", atom("safe")))

    const protoResult = engine.query(pred("protoTest", atom("safe")))
    expect(protoResult.solutions).toHaveLength(1)
    const proof = protoResult.solutions[0]!.proof
    expect(proof.kind).toBe("rule")
    if (proof.kind === "rule") {
      expect(Object.prototype.hasOwnProperty.call(proof.bindings, "__proto__")).toBe(true)
      expect(Object.getOwnPropertyDescriptor(proof.bindings, "__proto__")?.value).toEqual(
        atom("safe"),
      )
    }

    const engine2 = createReasonerEngine([
      {
        id: "r-free",
        head: pred("free", v("x")),
        body: [pred("open", v("x"), v("other"))],
      },
    ])
    engine2.facts.assert(pred("open", atom("a"), v("w")))
    const freeRes = engine2.query(pred("free", atom("a")))
    expect(freeRes.solutions).toHaveLength(1)
    const freeProof = freeRes.solutions[0]!.proof
    if (freeProof.kind === "rule") {
      expect(freeProof.bindings.x).toEqual(atom("a"))
      expect(freeProof.bindings.other).toEqual(v("w"))
    }

    // Separate engines stay completely isolated.
    expect(engine.facts.has(pred("open", atom("a"), v("w")))).toBe(false)
  })

  it("supports single-step forward materialization with deriveOnce and TMS support links", () => {
    const engine = createReasonerEngine([
      {
        id: "step1",
        head: pred("reachable", v("x"), v("y")),
        body: [pred("edge", v("x"), v("y"))],
      },
      {
        id: "step2",
        head: pred("reachable", v("x"), v("z")),
        body: [pred("reachable", v("x"), v("y")), pred("edge", v("y"), v("z"))],
      },
    ])

    const e1 = engine.facts.assert(pred("edge", atom("a"), atom("b")))
    const e2 = engine.facts.assert(pred("edge", atom("b"), atom("c")))

    const round1 = engine.deriveOnce?.()
    expect(round1).toBe(2)
    expect(engine.facts.has(pred("reachable", atom("a"), atom("b")))).toBe(true)
    expect(engine.facts.has(pred("reachable", atom("b"), atom("c")))).toBe(true)
    expect(engine.facts.has(pred("reachable", atom("a"), atom("c")))).toBe(false)
    expect(engine.facts.getDependents(e1.id)).toHaveLength(1)
    expect(engine.facts.getDependents(e2.id)).toHaveLength(1)

    const round2 = engine.deriveOnce?.()
    expect(round2).toBe(1)
    expect(engine.facts.has(pred("reachable", atom("a"), atom("c")))).toBe(true)

    const round3 = engine.deriveOnce?.()
    expect(round3).toBe(0)
  })
})
