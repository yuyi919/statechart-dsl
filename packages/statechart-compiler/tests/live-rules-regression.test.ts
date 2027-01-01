import { assert, expect, test } from "vite-plus/test"
import { createLiveRuleStore, loadLiveRules, toReasonerFacts } from "../src/browser.js"

const source = `machine Intake {
  events { STIMULUS(kind: string, intensity: number) }
  facts(event: STIMULUS) { intense = event.intensity >= 70 }
  ruleset arousalDelta(event: STIMULUS) strategy sum -> number {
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

test("queued updates skip invalid versions and synchronous rollback keeps the version counter", async () => {
  const store = createLiveRuleStore({ maxHistory: 1 })
  const [first, failed, second, third] = await Promise.all([
    store.apply(source),
    store.apply(source.replace("event.intensity", "event.typo")).then((result) => ({
      result,
      snapshot: store.snapshot(),
    })),
    store.apply(source.replace("25", "30")),
    store.apply(source.replace("25", "35")),
  ])
  assert(first.ok && !failed.result.ok && second.ok && third.ok)
  expect([first.bundle.version, second.bundle.version, third.bundle.version]).toEqual([1, 2, 3])
  expect(Object.isFrozen(failed.snapshot)).toBe(true)
  expect(failed.snapshot).toStrictEqual({
    current: first.bundle,
    version: 1,
    historyDepth: 0,
    lastDiagnostics: failed.result.diagnostics,
  })
  expect(store.snapshot()).toStrictEqual({
    current: third.bundle,
    version: 3,
    historyDepth: 1,
    lastDiagnostics: [],
  })
  const pending = store.apply(source)
  expect(store.rollback()).toBe(second.bundle)
  expect(store.rollback()).toBeNull()
  expect(store.snapshot()).toMatchObject({ current: { version: 2 }, version: 3, historyDepth: 0 })
  expect(await pending).toMatchObject({ ok: false, errors: [{ code: "apply-superseded" }] })
  expect(store.getCurrent()).toBe(second.bundle)
  expect(await store.apply(source)).toMatchObject({ ok: true, bundle: { version: 4 } })
  expect(store.rollback()).toBe(second.bundle)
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

test("count exports facts, the total and optional contribution in order, even at timestamp zero", async () => {
  const count = "ruleset hits(event: STIMULUS) strategy count -> number { | facts.intense }"
  const loaded = await loadLiveRules(source.replace("initial idle", count + "\n  initial idle"))
  assert(loaded.ok)
  for (const intense of [false, true]) {
    const trace = loaded.bundle.evaluateRuleset("hits", {
      context: {},
      event: { ...input.event, intensity: intense ? 80 : 0 },
    })
    const contribution = {
      predicateName: "rule_contribution",
      args: ["alice", "hits", "hits#0", 1],
      source: { kind: "base", origin: "statechart:Intake.hits#0" },
      meta: { timestamp: 0, tags: ["count", "hits#0"] },
    }
    expect(toReasonerFacts(trace, { subject: "alice", timestamp: 0 })).toStrictEqual([
      {
        predicateName: "fact_intense",
        args: ["alice", intense],
        source: { kind: "base", origin: "statechart:Intake.facts.intense" },
        meta: { timestamp: 0 },
      },
      {
        predicateName: "hits",
        args: ["alice", intense ? 1 : 0],
        source: { kind: "base", origin: "statechart:Intake.hits" },
        meta: { timestamp: 0, tags: intense ? ["count", "hits#0"] : ["count"] },
      },
      ...(intense ? [contribution] : []),
    ])
  }
})

test("TASK-6.5 reports a missing arm result once at the next token", async () => {
  const broken = source.replace("=> 25", "=>")
  const result = await loadLiveRules(broken)
  assert(!result.ok, "Expected the invalid rule update to be rejected")
  expect(result.errors).toHaveLength(1)
  expect(result.errors[0]).toMatchObject({ line: 6, column: 5 })
})
