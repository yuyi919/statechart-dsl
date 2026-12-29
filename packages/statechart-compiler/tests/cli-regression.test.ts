import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { readJsonInput } from "../src/cli/cli-util.js"
import {
  analyzeStatechartGrammarCoverage,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"

test.each(["ctx", "extra"])(
  "eval rejects unknown input key %s instead of evaluating defaults",
  (key) => {
    const input = JSON.stringify({ [key]: { trust: 5 }, event: { type: "STIMULUS" } })
    const report = readJsonInput(input)
    expect.assert(!report.ok)
    expect(report.error).toContain(key)
    expect(report.error).toContain("context")
  },
)

test("eval accepts optional context and event with arbitrary nested fields", () => {
  const input = { context: { ctx: 42 }, event: { type: "GO", extra: true } }
  expect(readJsonInput(JSON.stringify(input))).toEqual({ ok: true, input })
  expect(readJsonInput("{}")).toEqual({ ok: true, input: { context: {} } })
})

test.each([false, 0, null])("eval accepts a single falsy argument %j", (arg) => {
  const input = { context: {}, arg }
  expect(readJsonInput(JSON.stringify(input), "r")).toEqual({ ok: true, input })
})

test("outline distinguishes leaf, nested, parallel and final states", async () => {
  const result = await outlineStatechartSource(`machine Flow {
 events { NEXT }
 initial draft
 state draft { on NEXT -> review }
 state review { initial child final child on NEXT -> active }
 parallel active { region checks { initial done final done } }
 final approved
 }`)
  expect(result.ok).toBe(true)
  expect(result.machines[0]?.states).toEqual([
    { name: "draft", kind: "atomic" },
    { name: "review", kind: "compound" },
    { name: "active", kind: "parallel" },
    { name: "approved", kind: "final" },
  ])
})

test("validate keeps the parsed name even on a semantic error", async () => {
  const invalid = await validateStatechartSource(
    "machine Approval { initial missing final approved }",
  )
  expect(invalid).toMatchObject({ ok: false, machineName: "Approval" })
  expect((await validateStatechartSource("")).machineName).toBeNull()
})

test.each([
  ["!", "RuleUnaryBang", "RuleUnaryNot"],
  ["not ", "RuleUnaryNot", "RuleUnaryBang"],
])("coverage distinguishes the %s spelling", async (op, hit, miss) => {
  const report = await analyzeStatechartGrammarCoverage([
    {
      name: "ready.sc",
      source: `machine Approval { facts { isReady = true } ruleset ready -> boolean { | ${op}facts.isReady => false _ => true } }`,
    },
  ])
  expect(report.perFile[0]?.ok).toBe(true)
  expect(report.covered).toContain(hit)
  expect(report.missing).toContain(miss)
})

function run(model: string, input: unknown, status: number, ...flags: string[]) {
  const cli = join(import.meta.dirname, "../dist/cli/main.mjs")
  const root = join(import.meta.dirname, "../../../examples/models")
  const result = spawnSync(
    process.execPath,
    [
      "--disallow-code-generation-from-strings",
      cli,
      "eval",
      join(root, model),
      "--json",
      "-i",
      JSON.stringify(input),
      ...flags,
    ],
    { encoding: "utf8", timeout: 10000 },
  )
  expect(result.status, result.stderr || result.stdout).toBe(status)
  return JSON.parse(result.stdout)
}

test("CLI rejects mixed or misplaced business arguments before evaluation", () => {
  const model = "features/rule-inputs.sc"
  const arg = { enabled: true, limit: 10 }
  const args = { open: arg }
  for (const flags of [[], ["-r", "open"]]) {
    expect(run(model, { arg, args }, 1, ...flags)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/both 'arg' and 'args'/),
    })
  }
  expect(run(model, { arg: null }, 1)).toMatchObject({
    ok: false,
    error: expect.stringMatching(/batch.*'args'/i),
  })
  expect(run(model, { args }, 1, "-r", "open")).toMatchObject({
    ok: false,
    error: expect.stringMatching(/single.*'arg'/i),
  })
  expect(run(model, { arg: 0 }, 1, "-r", "")).toMatchObject({
    ok: false,
    error: expect.stringMatching(/ruleset.*non-empty/),
  })
}, 30000)

test("CLI accepts a single business value or a batch keyed by table", () => {
  const desk = "features/rule-inputs.sc"
  const policy = { enabled: true, limit: 10 }
  const event = { type: "APPLY", total: 11 }
  expect(run(desk, { event, arg: policy }, 0, "-r", "route")).toMatchObject({
    ok: true,
    results: { route: { value: { _tag: "Manual" }, matchedArms: [{ ruleId: "route#1" }] } },
  })
  expect(
    run(
      desk,
      { event, args: { route: policy, open: policy, reasons: { ...policy, enabled: false } } },
      0,
    ),
  ).toMatchObject({
    ok: true,
    results: {
      route: { value: { _tag: "Manual" } },
      open: { value: true },
      reasons: { value: ["paused", "over limit"] },
    },
  })
  expect(run(desk, { event, args: { open: policy } }, 1)).toMatchObject({
    ok: false,
    results: {},
    inputError: { path: "args.route", rule: "route" },
  })
  expect(run(desk, { args: { open: policy } }, 0)).toMatchObject({
    ok: true,
    results: { open: { value: true } },
    skipped: { route: { reason: "missing-event" }, reasons: { reason: "missing-event" } },
  })
}, 30000)

test("CLI dispatch is explicit for the review queue and the original werewolf counterexample", () => {
  const queue = "features/rule-event-domains.sc"
  const retry = { context: { limit: 500 }, event: { type: "RETRY", amount: 600 } }
  expect(run(queue, retry, 0)).toMatchObject({
    ok: true,
    results: {
      available: { value: true, facts: { enabled: true } },
      manual: { value: true, matchedArms: [{ ruleId: "manual#0" }] },
    },
    skipped: { original: { reason: "domain-mismatch", expected: ["SUBMIT"], actual: "RETRY" } },
  })
  expect(run(queue, retry, 1, "-r", "original")).toMatchObject({
    ok: false,
    results: {},
    skipped: {},
    inputError: { code: "rule-input", path: "event.type", rule: "original" },
  })
  expect(run(queue, { context: retry.context }, 0)).toMatchObject({
    ok: true,
    results: { available: { value: true } },
    skipped: { manual: { reason: "missing-event" }, original: { reason: "missing-event" } },
  })
  const table = "werewolf-configurable/table.sc"
  const census = {
    wolves: 1,
    gods: 1,
    villagers: 1,
    firstSeat: null,
    fallen: null,
    hunter: false,
    poisoned: false,
  }
  const frame = (type: string) => ({ context: { fromNight: false }, event: { type, census } })
  expect(run(table, frame("VOTE"), 1, "-r", "verdict")).toMatchObject({
    ok: false,
    inputError: { path: "event.type", expected: ["REPORT"], actual: "VOTE" },
    results: {},
  })
  expect(run(table, frame("VOTE"), 0)).toMatchObject({
    ok: true,
    skipped: { verdict: { reason: "domain-mismatch" } },
    facts: {},
    results: {},
  })
  expect(run(table, frame("REPORT"), 0, "-r", "verdict")).toMatchObject({
    ok: true,
    results: { verdict: { value: { _adt: "Verdict", _tag: "Night" } } },
  })
}, 30000)
test("CLI differentiates omission, explicit absence, raw events and invalid Option payloads", () => {
  const model = "features/optional-events.sc"
  const context = { standing: 80 }
  const single = (event: unknown, status: number) =>
    run(model, { context, event, arg: 50 }, status, "-r", "settle")
  const none = { _adt: "Option", _tag: "None" }
  const some = (value: object) => ({ _adt: "Option", _tag: "Some", value })
  const bid = { type: "BID", amount: 75 }
  expect(single(some(bid), 0)).toMatchObject({
    ok: true,
    results: {
      settle: { value: 75, matchedArms: [{ ruleId: "settle#0", bindings: { event: bid } }] },
    },
  })
  expect(single(none, 0)).toMatchObject({
    ok: true,
    results: { settle: { value: 80, matchedArms: [{ ruleId: "settle#2" }] } },
  })
  expect(run(model, { context }, 0)).toMatchObject({
    ok: true,
    results: {},
    facts: {},
    skipped: { settle: { reason: "missing-event" } },
  })
  for (const [event, path] of [
    [undefined, "event"],
    [bid, "event.type"],
    [{ ...none, _tag: "Invalid" }, "event._tag"],
    [some({ type: "OTHER" }), "event.value.type"],
    [some({ type: "BID" }), "event.value.amount"],
  ] as const)
    expect(single(event, 1)).toMatchObject({
      ok: false,
      results: {},
      facts: {},
      inputError: { code: "rule-input", path },
    })
}, 30000)
