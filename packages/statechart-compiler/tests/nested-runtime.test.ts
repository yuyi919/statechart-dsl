import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, type LiveEvalInput } from "../src/browser.js"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"
import { compileFixture } from "./compile-fixture.js"

const types = `
newtype Ticket = string
data Decision { Pick(ticket: Ticket, priority: number) Skip }
data Envelope { Wrap(decision: Decision) }
`

test("nested is keeps successful bindings local and discards failed matches in live and v6 rules", async () => {
  const source = `${types}
machine Probe {
  events { CHECK(packet: Envelope) }
  ruleset inspect(event: CHECK) -> string {
    | event.packet is Envelope.Wrap(Decision.Pick(Ticket(discarded), 0)) => discarded
    | event.packet is Envelope.Wrap(decision: Decision.Pick(Ticket(id), 1)) where id != "" => id
    _ => "miss"
  }
  initial Idle
  state Idle { on CHECK -> Idle }
}`
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const aot = await compileFixture<{
    evalRule_inspectWithTrace(input: LiveEvalInput): {
      matchedArms: readonly { bindings: unknown }[]
    }
  }>(source, "rules")
  function pick(value: string, priority: number) {
    return { _adt: "Decision", _tag: "Pick", ticket: { _tag: "Ticket", value }, priority }
  }
  for (const [decision, armIndex, value, bindings] of [
    [pick("A", 0), 0, "A", { discarded: "A" }],
    [pick("B", 1), 1, "B", { id: "B" }],
    [pick("", 1), 2, "miss", {}],
    [pick("C", 2), 2, "miss", {}],
    [{ _adt: "Decision", _tag: "Skip" }, 2, "miss", {}],
  ] as const) {
    const packet = { _adt: "Envelope", _tag: "Wrap", decision }
    const input = { context: {}, event: { type: "CHECK", packet } }
    for (const trace of [
      live.bundle.evaluateRuleset("inspect", input),
      aot.evalRule_inspectWithTrace(input),
    ]) {
      expect(trace).toMatchObject({
        value,
        matchedArms: [{ armIndex, result: value }],
      })
      expect(trace.matchedArms[0]?.bindings).toEqual(bindings)
    }
  }
})

test("v6 actor evaluates each nested event match and choice once across multiple arms", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".nested-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "route.sc")
  writeFileSync(
    source,
    `${types}
machine Route {
  context { selected: string = "" }
  events { START NEXT }
  actions { log(text: string) }
  facts { known = ctx.selected is _ }
  ruleset inspect -> string { ctx.selected is _ => ctx.selected _ => "miss" }
  ruleset guarded -> string { ctx.selected is _ where ctx.selected != "" => ctx.selected }
  ruleset decide -> Envelope { _ => Envelope.Wrap(Decision.Pick(Ticket("T"), 1)) }
  initial Idle
  state Idle {
    on START -> match decide {
      | Envelope.Wrap(Decision.Pick(Ticket(other), 0)) => Idle
      | Envelope.Wrap(Decision.Pick(priority: _, ticket: Ticket(id))) => Ready(id) assign { selected = id } / log(id)
      | _ => Idle
    }
  }
  state Ready(ticket: string) { on NEXT -> Choose assign { selected = "" } }
  choice Choose {
    match decide {
      | Envelope.Wrap(decision: Decision.Pick(Ticket(other), 0)) => Idle
      | Envelope.Wrap(decision: Decision.Pick(priority: _, ticket: Ticket(id))) => End(id) assign { selected = id }
      | _ => Idle
    }
  }
  state End(ticket: string) {}
}`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const ir = compileModuleIR(doc!.parseResult.value)
  const code = emitSource(ir)
  expect(code).not.toMatch(/if\s*\(true\)/)
  expect(code).not.toMatch(/return true\s*}\s*}\s*return false/)
  expect(code).not.toContain("Non-exhaustive choice: Choose")
  expect(code).not.toContain("Non-exhaustive ruleset: inspect")
  expect(code).not.toContain("Non-exhaustive ruleset: decide")
  expect(code).toContain("Non-exhaustive ruleset: guarded")

  // The DSL only lowers nested bindings today. Exercise a top-level binding directly in IR.
  const last = ir.machines[0]!.states.find((s) => s.name === "Choose")!.choice!.arms.at(-1)!
  last.pattern = { kind: "binding", name: "remaining" }
  expect(emitSource(ir)).not.toContain("Non-exhaustive choice: Choose")
  writeFileSync(join(stage, "route.mts"), code)
  writeFileSync(
    join(stage, "consumer.mts"),
    `
import assert from "node:assert/strict"
import { createActor } from "xstate"
import { implementRoute, rulesRoute } from "./route.mjs"

const trace = rulesRoute.evalRule_inspectWithTrace({ context: { selected: "A" }, event: { type: "START" } })
assert.equal(trace.facts.known, true)
assert.equal(trace.value, "A")
assert.equal(trace.matchedArms[0]?.armIndex, 0)
let calls = 0
const decide = rulesRoute.evalRule_decideWithTrace
rulesRoute.evalRule_decideWithTrace = (input) => {
  calls++
  return decide(input)
}
const seen: string[] = []
const actor = createActor(implementRoute({ actions: { log(text) { seen.push(text) } } })).start()
assert.equal(calls, 0)
actor.send({ type: "START" })
assert.equal(calls, 1)
assert.equal(actor.getSnapshot().value, "Ready")
assert.equal(actor.getSnapshot().context.selected, "T")
assert.equal(actor.getSnapshot().getInputs()["Route.Ready"]?.ticket, "T")
assert.deepEqual(seen, ["T"])
actor.send({ type: "NEXT" })
assert.equal(calls, 2)
assert.equal(actor.getSnapshot().value, "End")
assert.equal(actor.getSnapshot().context.selected, "T")
assert.equal(actor.getSnapshot().getInputs()["Route.End"]?.ticket, "T")
assert.deepEqual(seen, ["T"])
actor.stop()
`,
  )
  execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--strict",
      "--types",
      "node",
      "--module",
      "NodeNext",
      "--target",
      "ES2024",
      "consumer.mts",
    ],
    { cwd: stage, stdio: "inherit" },
  )
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: stage, stdio: "inherit" })
}, 20000)
