import { assert, expect, test } from "vite-plus/test"
import {
  atom,
  createReasonerEngine,
  pred,
  v,
  collectBaseEvidenceIds,
  collectProofFactIds,
} from "../src/index.ts"

test("TASK-6.4 distinct evidence and materialized shortcuts", () => {
  const x = v("x")
  const engine = createReasonerEngine([
    { id: "hurt", head: pred("hurt", x), body: [pred("insult", x)] },
    { id: "withdraw", head: pred("withdraw", x), body: [pred("hurt", x)] },
  ])
  const alice = atom("alice")
  const base = engine.facts.assert(pred("insult", alice))
  engine.facts.assert(pred("withdraw", atom("bob")))
  const goal = pred("withdraw", x)
  expect(engine.query(goal).stopReason).toBe("exhausted")
  engine.deriveOnce?.()
  engine.deriveOnce?.()
  const unique = engine.query(goal)
  expect(unique.stopReason).toBe("exhausted")
  expect(unique.solutions).toHaveLength(2)
  const paths = engine.query(goal, { dedupe: "none" })
  expect(paths.solutions).toHaveLength(4)
  const proofs = paths.solutions
    .filter(
      (s) => s.resolvedGoal.args[0]?.kind === "atom" && s.resolvedGoal.args[0].value === "alice",
    )
    .map((s) => s.proof)
  expect(proofs).toHaveLength(3)
  expect(new Set(proofs.flatMap((p) => [...collectProofFactIds(p)])).size).toBe(3)
  for (const proof of proofs)
    expect(collectBaseEvidenceIds(proof, engine.facts)).toEqual({
      evidenceIds: new Set([base.id]),
      unresolvedIds: new Set(),
    })
  engine.facts.retract(base.id)
  expect(collectBaseEvidenceIds(proofs[0]!, engine.facts).unresolvedIds).toEqual(new Set([base.id]))
})
test("TASK-6.4 counts unique goals and reports stopping limits", () => {
  const x = v("x")
  const engine = createReasonerEngine([
    { id: "loop", head: pred("loop", x), body: [pred("loop", x)] },
  ])
  for (const name of ["alice", "alice", "bob"]) engine.facts.assert(pred("p", atom(name)))
  const goal = pred("p", x)
  const result = engine.query(goal, { maxSolutions: 2 })
  expect(result.stopReason).toBe("maxSolutions")
  expect(result.solutions.map((s) => s.bindings.get("x"))).toEqual([atom("alice"), atom("bob")])
  expect(result.solutions[0]?.proof).toMatchObject({ kind: "fact", factId: "f1" })
  expect(engine.query(goal, { maxSolutions: 0 }).stopReason).toBe("maxSolutions")
  expect(engine.query(goal, { maxSteps: 1 })).toMatchObject({
    truncated: true,
    stopReason: "maxSteps",
  })
  expect(engine.query(pred("loop", x), { maxDepth: 1 })).toMatchObject({
    truncated: true,
    stopReason: "maxDepth",
  })
})
test("TASK-6.4 shared supports are resolved once, cycles and missing links are reported", () => {
  const e = createReasonerEngine()
  const p = pred("p")
  const a = e.facts.assert(p)
  const shared = e.facts.assert(p, { kind: "derived", ruleId: "shared", supportIds: [a.id] })
  const cyclic = e.facts.assert(p, {
    kind: "derived",
    ruleId: "cycle",
    supportIds: ["f3", "gone", shared.id, a.id],
  })
  const proof = e.query(p, { dedupe: "none" }).solutions[2]?.proof
  assert(proof)
  expect(collectBaseEvidenceIds(proof, e.facts)).toEqual({
    evidenceIds: new Set([a.id]),
    unresolvedIds: new Set([cyclic.id, "gone"]),
  })
})
