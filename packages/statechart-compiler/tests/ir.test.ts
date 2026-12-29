import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import {
  compileModuleIR,
  compileMachineToXState,
  createStatechartServices,
  type Model,
  type SourceSpan,
} from "../src/index.js"

test("CLI models lower to one serializable module with traceable declarations and edges", async () => {
  const files = ["checkout-parallel", "emotion-intake", "order-flow", "risk-order", "traffic-light"]
  const docs = await loadDocuments(
    files.map((name) => join(import.meta.dirname, "../../../examples/models/basics", name + ".sc")),
  )
  const ir = compileModuleIR(docs[0]!.parseResult.value)
  expect(ir).toStrictEqual(JSON.parse(JSON.stringify(ir)))
  expect(compileModuleIR(docs.at(-1)!.parseResult.value)).toStrictEqual(ir)

  function excerpt({ source: { uri, start, end, line } }: { source: SourceSpan }) {
    const doc = docs.find((d) => d.uri.toString() === uri)!.textDocument
    expect(doc.positionAt(start).line + 1).toBe(line)
    return doc.getText().slice(start, end)
  }

  expect(ir.machines.map((m) => m.name)).toEqual([
    "CheckoutFlow",
    "EmotionIntakeEngine",
    "OrderFlow",
    "RiskOrderFlow",
    "TrafficLight",
  ])
  const [checkout, emotion, order, risk, traffic] = ir.machines
  const [harbor] = await loadDocuments([
    join(import.meta.dirname, "../../../examples/models/fog-harbor/fog-harbor.sc"),
  ])
  docs.push(harbor!)
  const game = compileModuleIR(harbor!.parseResult.value)
  expect(game.machines.map((m) => m.name)).toEqual(["FogHarbor"])
  expect(excerpt(game.machines[0]!.rulesets[0]!)).toContain("ruleset progress strategy count")
  for (const node of [...ir.types, ...ir.machines]) expect(excerpt(node)).toContain(node.name)
  expect(checkout!.states[0]!.children[0]!.children[0]!.transitions[0]).toMatchObject({
    kind: "event",
    event: "PAY_OK",
    target: "active.payment.paid",
  })
  expect(emotion!.rulesets.map((r) => r.strategy)).toEqual(
    expect.arrayContaining(["sum", "max", "collect"]),
  )
  expect(traffic!.states[0]!.transitions[1]).toMatchObject({
    kind: "after",
    delayMs: 4000,
    target: "green",
  })

  for (const slot of order!.slots) expect(excerpt(slot).startsWith(slot.name)).toBe(true)
  expect(order!.slots).toContainEqual(
    expect.objectContaining({
      kind: "actor",
      name: "chargeCard",
      returnType: {
        kind: "named",
        name: "Promise",
        args: [{ kind: "named", name: "string", args: [] }],
      },
    }),
  )
  expect(order!.slots.map((s) => s.kind)).toEqual(
    expect.arrayContaining(["action", "guard", "actor"]),
  )
  const rejected = order!.states[2]!.invokes[0]!.branches[1]!
  expect(excerpt(rejected)).toContain("onError [ruleset mayRetry] -> charging reenter")
  expect(rejected).toMatchObject({
    kind: "onError",
    guard: { kind: "ruleset", name: "mayRetry" },
    target: "charging",
    reenter: true,
    assignments: [
      {
        name: "retryCount",
        value: {
          kind: "arithmetic",
          op: "+",
          left: { kind: "path", path: "ctx.retryCount" },
          right: { kind: "literal", value: 1 },
        },
      },
    ],
    actions: [{ name: "recordError", args: [{ kind: "path", path: "event.error" }] }],
  })

  expect(risk!.input).toMatchObject([{ name: "risk", type: { name: "RiskInput" } }])
  const rule = risk!.rulesets[0]!
  expect(excerpt(rule)).toContain("ruleset evaluateOrder(event: SUBMIT) -> Decision")
  expect(excerpt(rule.arms[3]!)).toContain("where score > 80")
  expect(rule.arms[3]!.condition).toMatchObject({
    kind: "is",
    where: { kind: "compare", op: ">", right: { kind: "literal", value: 80 } },
  })
  const match = risk!.states[0]!.transitions[0]!
  expect(excerpt(match)).toContain("on SUBMIT -> match evaluateOrder")
  if (match.kind !== "match") throw new Error("Expected match")
  expect(match.arms[1]).toMatchObject({
    pattern: {
      kind: "constructor",
      name: "Decision.Review",
      args: [{ pattern: { kind: "binding", name: "reason" } }],
    },
    target: "awaitingApproval",
    actions: [{ name: "notifyReviewer", args: [{ kind: "path", path: "reason" }] }],
  })
})

test("machine types stay local and facts are in dependency order", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  await parse("// 🧭\ntype Shared = string", {
    documentUri: "file:///m/types.sc",
    validation: true,
  })
  const doc = await parse(
    `machine A {
    type Local = (Shared | null)[]
    facts { later = facts.earlier earlier = true }
  }
  machine B { type Local = number }`,
    { documentUri: "file:///m/main.sc", validation: true },
  )
  const ir = compileModuleIR(doc.parseResult.value)
  expect(ir.types.map((t) => t.name)).toEqual(["Shared"])
  expect(ir.types[0]!.source).toEqual({ uri: "file:///m/types.sc", line: 2, start: 6, end: 26 })
  expect(ir.machines.map((m) => m.types)).toMatchObject([
    [
      {
        name: "Local",
        type: {
          kind: "array",
          element: { kind: "union", members: [{ name: "Shared" }, { value: null }] },
        },
      },
    ],
    [{ name: "Local", type: { kind: "named", name: "number" } }],
  ])
  expect(ir.machines[0]!.facts.map((f) => f.name)).toEqual(["earlier", "later"])
})

test("rejects unvalidated and erroneous inputs without modifying diagnostics", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const raw = await parse("machine A {}")
  expect(() => compileModuleIR(raw.parseResult.value)).toThrow(/validated/)
  const bad = await parse("type T = Missing", { validation: true })
  expect(() => compileModuleIR(bad.parseResult.value)).toThrow(/validated/)
  expect(bad.diagnostics?.map((d) => d.message)).toEqual(["Unknown type 'Missing'."])
})

test.each([
  ["built-in", "machine A { facts { a = facts.b b = facts.a } }"],
  ["fast", "machine A { initial x final f }"],
] as const)("rejects a module validated only with %s checks", async (category, text) => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(text, { validation: { categories: [category] } })
  expect(doc.diagnostics).toEqual([])
  expect(() => compileModuleIR(doc.parseResult.value)).toThrow(/validated/)
})

const huge = "9".repeat(310)
test.each([
  ["number", `type Huge = ${huge} machine A {}`],
  ["duration", `machine A { initial a state a { after ${huge}s -> f } final f }`],
])("rejects non-finite %s values before JSON serialization", async (kind, text) => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(text, { validation: true })
  expect(doc.diagnostics).toContainEqual(
    expect.objectContaining({ severity: 1, code: "non-finite-" + kind }),
  )
  const model = doc.parseResult.value
  expect(() => compileModuleIR(model)).toThrow(/validated/)
  // The single-machine API can receive a raw AST. Retain the lowering guard
  // even when validation would normally reject this document first.
  expect(() => compileMachineToXState(model.machines[0]!, model)).toThrow(
    `Non-finite ${kind} at ${doc.uri.toString()}:1`,
  )
})

test("a compound state defaults to its only child", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse("machine A { initial a state a { final f } }", {
    validation: { categories: ["built-in", "fast"] },
  })
  const model = doc.parseResult.value
  expect(compileMachineToXState(model.machines[0]!)).toContain('initial: "f"')
  expect(compileModuleIR(model).machines[0]!.states[0]!.initial).toBe("f")
})

test("state inputs and refinements survive lowering independently of assignments", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(
    `machine A {
    context { receipt: string | null = null }
    events { FAIL(reason: string) }
    initial Waiting("first")
    state Waiting(id: string) {
      on FAIL -> Failed(event.reason) assign { receipt = "saved" }
    }
    state Failed(reason: string) where { receipt: string } {
      after 1s -> Waiting("retry")
    }
  }`,
    { validation: true },
  )
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const machine = compileModuleIR(doc.parseResult.value).machines[0]!
  expect(machine.initialArgs).toEqual([{ kind: "literal", value: "first" }])
  const [waiting, failed] = machine.states
  expect(waiting).not.toHaveProperty("refinements")
  expect(waiting!.transitions[0]).toMatchObject({
    target: "Failed",
    targetArgs: [{ kind: "path", path: "event.reason" }],
    assignments: [{ name: "receipt", value: { kind: "literal", value: "saved" } }],
  })
  expect(failed).toMatchObject({
    params: [{ name: "reason", type: { kind: "named", name: "string" } }],
    refinements: [{ name: "receipt", type: { kind: "named", name: "string" } }],
    transitions: [{ targetArgs: [{ kind: "literal", value: "retry" }] }],
  })
})

test("choice arms and container completions have distinct edges and canonical targets", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(
    `machine A {
    context { choice: number = 1 }
    guards { allowed }
    actions { log }
    initial Work
    state Work {
      initial Route
      choice Route { match ctx.choice { | 0 => Retry(ctx.choice) assign { choice = 1 } | _ => Done } }
      state Retry(n: number) { after 1s -> Done }
      final Done
      onDone [guard allowed] -> Join / log
      onDone -> End
    }
    parallel Join {
      region A { initial Ready final Ready }
      region B { initial Ready final Ready }
      onDone -> End assign { choice = 2 }
    }
    final End
  }`,
    { validation: true },
  )
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const [work, join, end] = compileModuleIR(doc.parseResult.value).machines[0]!.states
  expect(work!.children[0]).toMatchObject({
    kind: "choice",
    transitions: [],
    choice: {
      selector: "ctx.choice",
      arms: [
        {
          pattern: { kind: "literal", value: 0 },
          target: "Work.Retry",
          targetArgs: [{ kind: "path", path: "ctx.choice" }],
          assignments: [{ name: "choice", value: { kind: "literal", value: 1 } }],
          actions: [],
        },
        { pattern: { kind: "wildcard" }, target: "Work.Done" },
      ],
    },
  })
  expect(work!.onDone).toMatchObject([
    { target: "Join", guard: { name: "allowed" }, actions: [{ name: "log" }] },
    { target: "End" },
  ])
  expect(join!.onDone).toMatchObject([
    { target: "End", assignments: [{ name: "choice", value: { value: 2 } }] },
  ])
  expect(end).not.toHaveProperty("onDone")
})
