import { assert, expect, test } from "vite-plus/test"
import { createLiveRuleStore, loadLiveRules, toReasonerFacts } from "../src/browser.js"

const source = `machine Intake {
  events { STIMULUS(kind: string, intensity: number) }
  facts { intense = event.intensity >= 70 }
  ruleset arousalDelta strategy sum -> number {
    | event.kind == "insult" => 25
    | facts.intense => 15
    _ => 0
  }
  initial idle
  state idle { on STIMULUS -> idle }
}`

const input = { context: {}, event: { type: "STIMULUS", kind: "insult", intensity: 80 } }

async function expectRejectedUpdate(update: string, name: string) {
  const store = createLiveRuleStore()
  const initial = await store.apply(source)
  assert(initial.ok)
  expect(initial.bundle.evaluateRuleset("arousalDelta", input).value).toBe(40)

  const result = await store.apply(update)
  assert(!result.ok, "Expected the invalid rule update to be rejected")
  expect(result.errors.some((error) => error.message.includes(name))).toBe(true)
  expect(store.getCurrent()).toBe(initial.bundle)
}

test("TASK-6.1 rejects an unknown event field before replacing live rules", async () => {
  await expectRejectedUpdate(source.replace("event.intensity", "event.intensitty"), "intensitty")
})

test("TASK-6.2 rejects a second ruleset with the same name", async () => {
  const duplicate = "ruleset arousalDelta strategy sum -> number { _ => 999 }"
  await expectRejectedUpdate(
    source.replace("initial idle", duplicate + "\n  initial idle"),
    "arousalDelta",
  )
})

test("TASK-6.3 exports the sum separately from its supporting arms", async () => {
  const result = await loadLiveRules(source)
  assert(result.ok)
  const trace = result.bundle.evaluateRuleset("arousalDelta", input)
  expect(trace.value).toBe(40)
  expect(trace.matchedArms.map((arm) => arm.result)).toEqual([25, 15])
  const seeds = toReasonerFacts(trace, { subject: "alice", timestamp: 1 })
  expect(
    seeds.filter((seed) => seed.predicateName === "arousalDelta").map((seed) => seed.args),
  ).toEqual([["alice", 40]])
  for (const arm of trace.matchedArms) {
    expect(
      seeds.some(
        (seed) =>
          seed.source.origin === "statechart:Intake." + arm.ruleId &&
          seed.args.includes(Number(arm.result)),
      ),
    ).toBe(true)
  }
})

test("TASK-6.5 reports a missing arm result once at the next token", async () => {
  const broken = source.replace("=> 25", "=>")
  const result = await loadLiveRules(broken)
  assert(!result.ok, "Expected the invalid rule update to be rejected")
  expect(result.errors).toHaveLength(1)
  expect(result.errors[0]).toMatchObject({ line: 6, column: 5 })
})
