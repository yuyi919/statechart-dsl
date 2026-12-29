import { comparable } from "./trace-comparison.js"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, RuleInputError, toReasonerFacts } from "../src/browser.js"
import { compileDualFixture } from "./dual-fixture.js"

const policyType = `type Policy = { min: number, labels: string[], label?: string }`
const prices = `machine Prices {
  context { divisor: number = 1 }
  events { PAY(policy: Policy) SKIP }
  facts { base = 9 / ctx.divisor }
  facts(event: PAY) { threshold = event.policy.min }
  predicate valid(x: number) { x >= 0 }
  ruleset always(n: number) { _ => n + facts.base }
  ruleset matches(event: PAY, p: Policy) { event.policy == p => p.min _ => -1 }
  ruleset tags(event: PAY, p: Policy) strategy collect {
    valid(p.min) => p.labels
    | p.min > 4 => event.policy.labels
  }
  ruleset hidden(label: Policy) { label is { label } if label is string => label _ => "" }
  ruleset optional(n: number | null) { n is number => true _ => false }
}`
const model = policyType + "\n" + prices
const context = { divisor: 1 }
const p = { min: 5, labels: ["A"], label: "tag" }
const event = { type: "PAY", policy: p }
const args = { always: 0, matches: p, tags: p, hidden: p, optional: null }

const minimal = `machine Minimal {
  ruleset fee(n: number) { _ => n }
}`
const flat = `machine Flat {
  events { A(n: number) B }
  ruleset n(event: A, k: number) { _ => k + event.n }
}`
const invoked = `machine Invoked {
  events { GO(n: number) }
  actors { load: Promise<number> }
  ruleset eligible(n: number) { n >= 5 => true _ => false }
  initial Ready
  state Ready { on GO -> Attempt(event.n) }
  state Attempt(n: number) {
    invoke load {
      onDone [ruleset eligible(event.output + input.n)] -> Accepted
      onDone -> Rejected
    }
  }
  final Accepted
  final Rejected
}`

const gates = `machine Gates {
  events { CHECK(run: boolean, n: number) TRY(n: number) }
  context { passed: number = 0 }
  output: number
  facts(event: CHECK | TRY) { plus = event.n + 4 }
  ruleset check(value: number) { value > 0 => true _ => false }
  predicate active(b: boolean) { b }
  initial Ready
  state Ready {
    on CHECK [active(event.run) and ruleset check(event.n + 1)] -> Done
    on CHECK -> Failed
    on TRY -> Via
  }
  choice Via {
    match check(event.n) { true => Done assign { passed = facts.plus } | false => Failed }
  }
  final Done output ctx.passed
  final Failed output -1
}`

test("strict standalone, pure and Effect consumers agree on input, dispatch and runtime traces", async ({
  onTestFinished,
}) => {
  const desk = readFileSync(
    new URL("../../../examples/models/features/rule-inputs.sc", import.meta.url),
    "utf8",
  )
  const consumer = readFileSync(
    new URL("./ruleset-arguments-consumer.mts.txt", import.meta.url),
    "utf8",
  )
  const dir = await compileDualFixture(
    [policyType, desk, prices, gates, minimal, flat, invoked].join("\n"),
    onTestFinished,
    consumer,
  )
  const raw = execFileSync(
    process.execPath,
    ["--disallow-code-generation-from-strings", "consumer.mjs"],
    { cwd: dir, encoding: "utf8" },
  )
  const bundle = await live()
  const report = bundle.evaluateAll({ context, event, args })
  expect(JSON.parse(raw)).toEqual({
    ...report,
    results: Object.fromEntries(
      Object.entries(report.results).map(([name, trace]) => [name, comparable(trace)]),
    ),
  })
}, 45000)

async function live() {
  const load = await loadLiveRules(model)
  assert(load.ok, JSON.stringify(load.diagnostics))
  return load.bundle
}
test("single and batch inputs share evidence, keep business values out of bindings and permit shadowing", async () => {
  const bundle = await live()
  const batch = bundle.evaluateAll({ context, event, args })
  expect(batch).toMatchObject({ ok: true, facts: { base: 9, threshold: 5 }, skipped: {} })
  for (const [name, arg] of Object.entries(args)) {
    expect(batch.results[name]).toEqual(bundle.evaluateRuleset(name, { context, event, arg }))
  }
  expect(batch.results.matches).toMatchObject({
    value: 5,
    matchedArms: [{ ruleId: "matches#0", bindings: {} }],
  })
  expect(batch.results.always).toMatchObject({ value: 9, facts: { base: 9 } })
  expect(batch.results.tags).toMatchObject({
    value: [["A"], ["A"]],
    matchedArms: [{ ruleId: "tags#0" }, { ruleId: "tags#1" }],
  })
  expect(batch.results.hidden).toMatchObject({
    value: "tag",
    matchedArms: [{ bindings: { label: "tag" } }],
  })
  expect(batch.results.optional?.value).toBe(false)
  expect(JSON.stringify(toReasonerFacts(batch.results.matches!))).not.toContain("fact_p")
  expect(bundle.evaluateRuleset("matches", { context, event, arg: { ...p } }).value).toBe(-1)
})

test("only active business arguments are required, once, before any facts", async () => {
  const bundle = await live()
  const reads: string[] = []
  const policy = {
    get min() {
      reads.push("min")
      return 5
    },
    labels: ["A"],
    get unused() {
      throw Error("extra")
    },
  }
  const one = bundle.evaluateAll({
    context,
    event: { type: "PAY", policy },
    get args() {
      reads.push("args")
      return {
        ...args,
        get matches() {
          reads.push("matches")
          return policy
        },
        tags: policy,
        hidden: policy,
      }
    },
  })
  expect(one.ok).toBe(true)
  expect(reads).toEqual(["min", "args", "matches"])
  const skip = {
    ...args,
    get matches() {
      throw Error("skip")
    },
    get tags() {
      throw Error("skip")
    },
  }
  expect(bundle.evaluateAll({ context, event: { type: "SKIP" }, args: skip })).toMatchObject({
    ok: true,
    skipped: { matches: { actual: "SKIP" }, tags: { actual: "SKIP" } },
    results: { hidden: { value: "tag" } },
  })
  expect(
    bundle.evaluateFacts({
      context,
      get args(): never {
        throw Error("unused")
      },
    }),
  ).toEqual({ base: 9 })
  expect(
    bundle.reportRuleset("tags", {
      context,
      get arg() {
        throw Error("not yet")
      },
    }),
  ).toMatchObject({ ok: false, inputError: { path: "event" } })
  expect(() => bundle.evaluateRuleset("always", { context })).toThrow(RuleInputError)
  expect(bundle.reportRuleset("always", { context, arg: Infinity })).toMatchObject({
    ok: false,
    inputError: { path: "arg", rule: "always" },
  })
  expect(
    bundle.evaluateAll({
      context: { divisor: 0 },
      event,
      args: { ...args, tags: { min: 1, labels: [123] } },
    }),
  ).toMatchObject({
    ok: false,
    results: {},
    facts: {},
    inputError: { rule: "tags", path: "args.tags.labels[0]" },
  })
  expect(bundle.evaluateAll({ context, args: Object.create(args) })).toMatchObject({
    ok: false,
    inputError: { rule: "always", path: "args.always" },
  })
  expect(bundle.reportRuleset("tags", { context, event, arg: { min: 0 } })).toMatchObject({
    ok: false,
    inputError: { path: "arg.labels" },
  })
})

test("no active parameters means the argument map is not read", async () => {
  const load = await loadLiveRules(
    `machine M { events { A B } ruleset r(event:A, value:number) { _ => value } }`,
  )
  assert(load.ok)
  const status = load.bundle.evaluateAll({
    context: {},
    event: { type: "B" },
    get args(): never {
      throw Error("unused")
    },
  })
  expect(status).toMatchObject({ ok: true, results: {}, skipped: { r: { actual: "B" } } })
})

test("scalar input snapshots agree with a typed event aliased as the argument map", async () => {
  const load = await loadLiveRules(flat)
  assert(load.ok)
  let reads = 0
  const a = {
    type: "A",
    get n() {
      return ++reads
    },
  }
  const report = load.bundle.evaluateAll({ context: {}, event: a, args: a })
  expect(report).toMatchObject({ ok: true, results: { n: { value: 2 } } })
  expect(reads).toBe(1)
  const simple = await loadLiveRules(minimal)
  assert(simple.ok)
  for (const fee of [NaN, Infinity, "1"]) {
    expect(simple.bundle.evaluateAll({ context: {}, args: { fee } })).toMatchObject({
      ok: false,
      inputError: { path: "args.fee" },
    })
  }
  expect(simple.bundle.evaluateRuleset("fee", { context: {}, arg: -0 }).value).toBe(0)
})
