import { compileFixture } from "./compile-fixture.js"
import type { LiveEvalInput } from "../src/browser.js"
import { execFileSync } from "node:child_process"
import { compileDualFixture } from "./dual-fixture.js"
import { assert, expect, test } from "vite-plus/test"
import {
  loadLiveRules,
  RuleInputError,
  toReasonerFacts,
  outlineStatechartSource,
} from "../src/browser.js"

export const source = `type Item = { n: number, memo?: string }
data Packet { One(item: Item) Many(items: Item[]) }
machine Dispatch {
  context { divisor: number = 1 }
  events { A(item: Item) B(item: Item) STOP C(packet: Packet) }
  internalEvents { SECRET(item: Item) }
  emitted { OUT }
  facts { common = 2 }
  facts(event: A | B | SECRET) { twice = event.item.n * facts.common }
  facts(event: A) { extra = facts.twice / ctx.divisor }
  ruleset base -> number { _ => facts.common }
  ruleset general(event: A | B | SECRET) -> number { _ => facts.twice + event.item.n }
  ruleset narrow(event: A) -> number { _ => facts.extra }
  ruleset hidden(event: SECRET) -> number { _ => 9 }
  ruleset typed(event: C) -> boolean { _ => true }
}`
const context = { divisor: 1 }
test("dispatches before validation and projects one immutable input into per-rule evidence", async () => {
  const result = await loadLiveRules(source)
  assert(result.ok, JSON.stringify(result.diagnostics))
  const bundle = result.bundle
  const calls: string[] = []
  const input = {
    context,
    event: {
      get type() {
        calls.push("type")
        return "A"
      },
      get item() {
        calls.push("item")
        return {
          get n() {
            calls.push("n")
            return 3
          },
          get ignored() {
            throw Error("extra")
          },
        }
      },
    },
  }
  const all = bundle.evaluateAll(input)
  expect(calls).toEqual(["type", "item", "n"])
  expect(all).toMatchObject({
    ok: true,
    facts: { common: 2, twice: 6, extra: 6 },
    skipped: { typed: { status: "skipped", actual: "A", expected: ["C"] } },
  })
  expect(Object.keys(all.results)).toEqual(["base", "general", "narrow"])
  expect(all.results.base!.facts).toEqual({ common: 2 })
  expect(all.results.general!.facts).toEqual({ common: 2, twice: 6 })
  expect(all.results.general!.value).toBe(9)
  expect(all.results.general).toEqual(bundle.evaluateRuleset("general", input))
  expect(JSON.stringify(toReasonerFacts(all.results.general!))).not.toContain("fact_extra")
  expect(bundle.evaluateFacts({ context })).toEqual({ common: 2 })
  expect(bundle.evaluateAll({ context })).toMatchObject({
    ok: true,
    skipped: { general: { reason: "missing-event", expected: ["A", "B"] } },
  })
  expect(bundle.reportRuleset("general", { context })).toMatchObject({
    ok: false,
    results: {},
    skipped: {},
    inputError: { path: "event" },
  })
  expect(
    bundle.evaluateRuleset("general", {
      context: { divisor: 0 },
      event: { type: "A", item: { n: 4 } },
    }).value,
  ).toBe(12)
  expect(
    bundle.evaluateAll({ context: { divisor: 0 }, event: { type: "A", item: { n: 4 } } }),
  ).toMatchObject({
    ok: false,
    error: expect.stringMatching(/Division by zero/),
    results: {},
    facts: {},
  })
  expect(await outlineStatechartSource(source)).toMatchObject({
    machines: [
      {
        factDomains: { twice: ["A", "B", "SECRET"], extra: ["A"] },
        rulesets: expect.arrayContaining([
          expect.objectContaining({ name: "narrow", eventDomain: ["A"] }),
        ]),
      },
    ],
  })
})
test("refuses malformed, missing, private, out-of-domain and non-finite inputs before any fallback", async () => {
  const result = await loadLiveRules(source)
  assert(result.ok)
  const { bundle } = result
  for (const event of [
    {},
    { type: "STOP" },
    { type: "OUT" },
    { type: "SECRET" },
    { type: "UNKNOWN" },
    { type: "B" },
    { type: "A", item: {} },
    { type: "A", item: Object.create({ n: 4 }) },
    { type: "A", item: { n: NaN } },
  ]) {
    expect(() => bundle.evaluateRuleset("general", { context, event })).toThrow(RuleInputError)
    expect(bundle.reportRuleset("general", { context, event })).toMatchObject({
      ok: false,
      inputError: { code: "rule-input", rule: "general", expected: ["A", "B"] },
    })
    expect(bundle.evaluateAll({ context, event }).ok).toBe(event.type === "STOP")
  }
  for (const packet of [
    { _tag: "One", item: { n: 1 } },
    { _adt: "Packet", _tag: "Many", items: [{ n: "bad" }] },
  ]) {
    expect(bundle.evaluateAll({ context, event: { type: "C", packet } })).toMatchObject({
      ok: false,
      inputError: { code: "rule-input" },
    })
  }
  expect(
    bundle.evaluateRuleset("typed", {
      context,
      event: {
        type: "C",
        packet: { _adt: "Packet", _tag: "One", item: { n: 0, memo: undefined } },
      },
    }).value,
  ).toBe(true)
})
test("all skipped reads neither unrelated payloads nor the common facts block", async () => {
  const result = await loadLiveRules(
    `machine M { events { A B(n:number) } facts { f = 1 / ctx.d } context { d:number = 1 } ruleset r(event: A) -> boolean { _ => true } }`,
  )
  assert(result.ok)
  const input = {
    context: { d: 0 },
    event: {
      type: "B",
      get n() {
        throw Error("unreachable")
      },
    },
  }
  expect(result.bundle.evaluateAll(input)).toMatchObject({
    ok: true,
    results: {},
    facts: {},
    skipped: { r: { actual: "B", expected: ["A"] } },
  })
  expect(result.bundle.reportRuleset("r", input)).toMatchObject({
    ok: false,
    inputError: { actual: "B", expected: ["A"] },
  })
})

test("compiled public rules narrow signatures, isolate internal events and preserve scalar returns", async ({
  onTestFinished,
}) => {
  const consumer = `import assert from "node:assert/strict"
import {rulesDispatch as rules, RuleInputError} from "./src/rules.js"
const context = {divisor:1}
let n=0
const sample = {context,event:{type:"A" as const,item:{get n(){n++;return 3}}}}
const batch = rules.evaluateAll(sample)
assert.equal(n,1)
assert(batch.ok)
assert.equal(batch.results.general!.value,9)
assert.equal(batch.results.narrow!.value,6)
assert.deepEqual(batch.results.base!.facts,{common:2})
assert.deepEqual(batch.results.general!.facts,{common:2,twice:6})
assert.deepEqual(batch.skipped.typed.expected,["C"])
assert.deepEqual(batch.facts,{common:2,twice:6,extra:6})
assert.equal(rules.evalRule_base({context}),2)
assert.equal(rules.evalRule_narrow(sample),6)
assert.equal(rules.evalRule_generalWithTrace(sample).facts.twice,6)
assert(!rules.reportRule_narrow({context}).ok)
assert.deepEqual(rules.computeFacts({context}),{common:2})
assert.deepEqual(rules.computeFacts(sample),batch.facts)
assert.equal(rules.evaluateAll({context}).ok,true)
assert.equal(rules.reportRule_narrow({context,event:{type:"STOP"}}).ok,false)
if(false){
  // @ts-expect-error domain excludes B
  rules.evalRule_narrow({context,event:{type:"B",item:{n:2}}})
  // @ts-expect-error hidden facts cannot enter general
  rules.evalRule_generalWithTrace(sample).facts.extra
  // @ts-expect-error eventless snapshots exclude twice
  rules.computeFacts({context}).twice
  // @ts-expect-error internal-only rules are private
  rules.evalRule_hidden({context})
  // @ts-expect-error reject the internal tag even on mixed rules
  rules.evalRule_general({context,event:{type:"SECRET",item:{n:1}}})
}
for(const event of [{type:"B",item:{n:1}},{type:"A",item:{}},{type:"A",item:{n:Infinity}},{type:"SECRET"}]){
  // @ts-expect-error JS callers can supply malformed data
  assert.throws(()=>rules.evalRule_narrow({context,event}),RuleInputError)
}
`
  const dest = await compileDualFixture(source, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit" })
}, 40000)

test("compiled fact copies reflect the consumer's event subset in results and traces", async ({
  onTestFinished,
}) => {
  const model = `machine Subset {
    events { A(x: number) B(x: number) OTHER(x: string) }
    internalEvents { LOCAL(x: boolean) }
    facts(event: A | B | OTHER) { raw = event.x copy = facts.raw boxed = Option.Some(facts.copy) }
    predicate positive(n: number) { n > 0 }
    facts(event: A | B) { plus = facts.copy + 1 valid = positive(facts.copy) }
    facts(event: LOCAL) { secret = event.x }
    facts(event: A | LOCAL) { supplied = event.x }
    ruleset either(event: A | LOCAL) -> boolean { _ => true }
    ruleset numberOnly(event: A) -> number { _ => facts.plus }
    ruleset textOnly(event: OTHER) -> string { _ => facts.copy }
    ruleset wrapped(event: B) -> Option<number> { _ => facts.boxed }
  }`
  const result = await loadLiveRules(model)
  assert(result.ok, JSON.stringify(result.diagnostics))
  const a = { context: {}, event: { type: "A", x: 2 } }
  expect(result.bundle.evaluateRuleset("numberOnly", a).value).toBe(3)
  const dest = await compileDualFixture(
    model,
    onTestFinished,
    `import assert from "node:assert/strict"
import { rulesSubset as rules } from "./src/rules.js"
const a={context:{},event:{type:"A" as const,x:2}}
const copy:number=rules.evalRule_numberOnlyWithTrace(a).facts.copy
const text:string=rules.evalRule_textOnlyWithTrace({context:{},event:{type:"OTHER",x:"hello"}}).facts.copy
assert.equal(copy,2)
assert.equal(text,"hello")
const batch=rules.evaluateAll(a)
assert(batch.ok)
assert.equal(batch.results.numberOnly!.value,3)
const raw:number=batch.results.numberOnly!.facts.raw
assert.equal(raw,2)
const fromMixed:number=rules.evalRule_eitherWithTrace(a).facts.supplied
const fromBatch:number=batch.results.either!.facts.supplied
const fromView:number|undefined=batch.facts.supplied
const report=rules.reportRule_either(a)
assert(report.ok)
const fromReport:number=report.results.either.facts.supplied
assert.deepEqual([fromMixed,fromBatch,fromView,fromReport],[2,2,2,2])
if (false) {
  // @ts-expect-error no private-only facts in the public snapshot
  batch.facts.secret
  // @ts-expect-error batch may be skipped and its event facts absent
  const plus:number=batch.facts.plus
}
`,
  )
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit" })
}, 40000)

test("a validated payload keeps object equality, own-key semantics and one read per aliased field", async () => {
  const model = `type Row = { n:number }
    machine Shared {
      input { row: Row }
      context { cur: Row = input.row }
      events { A(one:Row, two:Row) }
      facts(event:A){ same = event.one == event.two }
      ruleset ok(event:A) -> boolean {
        facts.same and event.one == ctx.cur and event.one.n == 1 and event.two.n == 1 => true
        _ => false
      }
    }`
  const result = await loadLiveRules(model)
  assert(result.ok, JSON.stringify(result.diagnostics))
  const rules = await compileFixture<{ evalRule_ok: (input: LiveEvalInput) => boolean }>(
    model,
    "rules",
  )
  for (const run of [
    (input: LiveEvalInput) => result.bundle.evaluateRuleset("ok", input).value,
    rules.evalRule_ok,
  ]) {
    let calls = 0
    const row = {
      get n() {
        return ++calls
      },
      get ignored() {
        throw Error("extra")
      },
    }
    const input = { context: { cur: row }, event: { type: "A", one: row, two: row } }
    expect(run(input)).toBe(true)
    expect(calls).toBe(1)
    const other = { n: 1 }
    expect(run({ context: { cur: other }, event: { type: "A", one: other, two: { n: 1 } } })).toBe(
      false,
    )
  }
})

test("open unions preserve declared pattern fields in either order, including nested rows", async () => {
  const model = `type Basic = { id:number }
type Product = { id:number, qty:number }
type First = { row:Basic } | { row:Product }
type Last = { row:Product } | { row:Basic }
machine Inventory {
  events { A(left:First, right:Last) }
  ruleset quantity(event:A) -> number {
    event.left.row is { qty } where qty is number => qty
    _ => 0
  }
  ruleset reversed(event:A) -> number {
    event.right.row is { qty } where qty is number => qty
    _ => 0
  }
}`
  const live = await loadLiveRules(model)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const compiled = await compileFixture<Pick<typeof live.bundle, "evaluateAll">>(model, "rules")
  for (const engine of [live.bundle, compiled]) {
    let reads = 0
    const item = {
      row: {
        id: 1,
        get qty() {
          return 4 * ++reads
        },
        get ignored() {
          throw Error("extra")
        },
      },
    }
    const both = (row: object) =>
      engine.evaluateAll({ context: {}, event: { type: "A", left: row, right: row } })
    expect(both(item)).toMatchObject({
      ok: true,
      results: { quantity: { value: 4 }, reversed: { value: 4 } },
    })
    expect(reads).toBe(1)
    expect(both({ row: { id: 1 } })).toMatchObject({
      ok: true,
      results: { quantity: { value: 0 }, reversed: { value: 0 } },
    })
  }
})

test("standalone rule errors belong to the machine, so star exports cannot collide", async () => {
  const standalone = await compileFixture<{
    rulesDispatch: {
      evalRule_typed(input: LiveEvalInput): boolean
      RuleInputError: typeof RuleInputError
    }
  }>(source)
  expect(standalone).not.toHaveProperty("RuleInputError")
  expect(() => standalone.rulesDispatch.evalRule_typed({ context })).toThrow(
    standalone.rulesDispatch.RuleInputError,
  )
})
