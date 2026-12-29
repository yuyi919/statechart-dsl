import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { assert, expect, test } from "vite-plus/test"
import { RuleStepLimitError, loadLiveRules, type LiveEvalInput } from "../src/browser.js"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"
import { compileFixture } from "./compile-fixture.js"
import { compileDualFixture } from "./dual-fixture.js"

const collections = `
error Mixed(xs: number[] | string[])
error Dict(xs: Record<string, number>)
error Unique(xs: Set<number>)
error Lookup(xs: Map<string, number>)
`

const source = `
${collections}
error PaymentDeclined(reason: string, code: number)
error Timeout
type P = Promise<string>
error Bad(x: Awaited<P>)
error Wide(x: Exclude<string,"abc">)
error Impossible(x: Extract<string,"abc">)
type PaymentError = PaymentDeclined | Timeout
type Reply = Result<string, PaymentError>
type Details = { attempts: number[], note?: string }
error Report(error: PaymentError, details: Option<Details>, hint: string | undefined)

machine Pay {
  context { error: PaymentError = Timeout() }
  events { CHECK(error: Reply) SEND(reason: string) EXPIRE }
  ruleset decide(event: CHECK | SEND | EXPIRE) -> Reply {
    | event.type == "EXPIRE" => Result.Err(Timeout())
    _ => Result.Err(PaymentDeclined(event.reason, 403))
  }
  ruleset inspect(event: CHECK | SEND | EXPIRE) -> string {
    | event.error is Result.Err(Timeout()) => "expired"
    | event.error is Result.Err(PaymentDeclined(msg, 403)) => msg
    | event.error is Result.Err(error: PaymentDeclined(code: n, reason: text)) => text
    _ => "paid"
  }
  ruleset unwrap(event: CHECK | SEND | EXPIRE) -> PaymentError {
    | event.error is Result.Err(Timeout) => Timeout
    _ => ctx.error
  }
  initial Idle
  state Idle {
    on CHECK -> Idle
    on EXPIRE -> Idle
    on SEND -> match decide(event) {
      | Result.Err(PaymentDeclined(reason, code)) => Idle assign { error = PaymentDeclined(reason, code) }
      | Result.Err(Timeout()) => Idle assign { error = Timeout() }
      | Result.Ok(_) => Idle
    }
  }
}`

test("generated error brands are private and guards validate own fields recursively", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".error-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const path = join(stage, "pay.sc")
  writeFileSync(path, source)
  const [doc] = await loadDocuments([path])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1).map((d) => d.message)).toEqual([])
  const ir = compileModuleIR(doc!.parseResult.value)
  expect(ir.types.find((t) => t.name === "Timeout")?.kind).toBe("error")
  writeFileSync(join(stage, "pay.mts"), emitSource(ir))
  writeFileSync(
    join(stage, "consumer.mts"),
    `
import assert from "node:assert/strict"
import { Mixed, Bad, Wide, Impossible, PaymentDeclined, Timeout, Report, Result, Option, type PaymentError, type Reply } from "./pay.mjs"

let reads = 0
const xs = ["a","b"]
Object.defineProperty(xs, 1, {get() {return ++reads === 1 ? "b" : 3}})
assert(Mixed.is(Mixed(xs)))
assert.equal(reads, 1)
assert(Bad.is(Bad("ok")))
// @ts-expect-error Awaited<P> takes the fulfilled string
assert(!Bad.is(Bad(Promise.resolve(3))))
assert(Wide.is(Wide("abc")))
// @ts-expect-error string does not extend "abc"
assert(!Impossible.is(Impossible("abc")))

const declined: PaymentDeclined = PaymentDeclined("limit", 403)
const timeout: Timeout = Timeout()
const reply: Reply = Result.Err(declined)
const tag: "PaymentDeclined" = declined._tag
// @ts-expect-error plain data lacks the private brand
const fake: PaymentError = { _tag: "PaymentDeclined", reason: "limit", code: 403 }
// @ts-expect-error nullary errors also require their own brand
const forged: Reply = Result.Err({ _tag: "Timeout" } as const)
// @ts-expect-error errors have no ADT owner
declined._adt
// @ts-expect-error code is required
PaymentDeclined("limit")

assert.deepEqual(declined, { _tag: "PaymentDeclined", reason: "limit", code: 403 })
assert.deepEqual(timeout, { _tag: "Timeout" })
assert.deepEqual(Reflect.ownKeys(timeout), ["_tag"])
assert.deepEqual(Reflect.ownKeys(declined).sort(), ["_tag", "code", "reason"])
const plain: unknown = JSON.parse(JSON.stringify(declined))
assert(PaymentDeclined.is(plain))
const narrowed: PaymentDeclined = plain
assert(Timeout.is(timeout))
assert(!Timeout.is(Object.create(timeout)))
assert(!Timeout.is({ ...timeout, _adt: undefined }))
for (const invalid of [
  null, 0, { ...declined, _tag: "Other" }, { ...declined, _adt: "Fake" },
  { _tag: tag, reason: "limit" }, { ...declined, code: "403" }, { ...declined, reason: null },
  Object.assign(Object.create({ _tag: tag }), { reason: "limit", code: 403 }),
  Object.assign(Object.create({ code: 403 }), { _tag: tag, reason: "limit" }),
]) assert(!PaymentDeclined.is(invalid))

const report = Report(timeout, Option.Some({ attempts: [1, 2] }), undefined)
assert(Report.is(report))
assert(Report.is(Report(declined, Option.None, "retry")))
assert(!Report.is({ _tag: "Report", error: timeout, details: Option.None }))
assert(!Report.is({ ...report, error: { ...declined, code: false } }))
assert(!Report.is({ ...report, details: Option.Some({ attempts: [1, "2"] }) }))
assert(!Report.is({ ...report, details: Option.Some({ attempts: [], note: 1 }) }))
assert(!Report.is({ ...report, details: Option.Some(Object.create({ attempts: [] })) }))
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

test("live and v6 distinguish Timeout() from a binding in nested error unions", async () => {
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const { bundle } = live
  type Trace = { value: unknown; matchedArms: readonly { bindings: unknown }[] }
  const aot = await compileFixture<Record<string, (input: LiveEvalInput) => Trace>>(source, "rules")
  const timeout = { _tag: "Timeout" }
  const declined = { _tag: "PaymentDeclined", reason: "limit", code: 403 }
  const err = (error: unknown) => ({ _adt: "Result", _tag: "Err", error })
  const check = (error: unknown) => ({ type: "CHECK", error })
  function verify(
    rule: string,
    event: Record<string, unknown>,
    armIndex: number,
    value: unknown,
    bindings = {},
  ) {
    const input = { context: { error: timeout }, event }
    for (const trace of [
      bundle.evaluateRuleset(rule, input),
      aot[`evalRule_${rule}WithTrace`]!(input),
    ]) {
      expect(trace.value).toStrictEqual(value)
      expect(trace.matchedArms).toMatchObject([{ armIndex, result: value }])
      expect(trace.matchedArms[0]?.bindings).toEqual(bindings)
    }
  }
  verify("decide", { type: "SEND", reason: "limit" }, 1, err(declined))
  verify("decide", { type: "EXPIRE" }, 0, err(timeout))
  verify("inspect", check(err(timeout)), 0, "expired")
  verify("inspect", check(err(declined)), 1, "limit", { msg: "limit" })
  verify("inspect", check(err({ ...declined, code: 409 })), 2, "limit", { n: 409, text: "limit" })
  verify("unwrap", check(err(declined)), 0, declined, { Timeout: declined })
  verify("unwrap", check({ _adt: "Result", _tag: "Ok", value: "paid" }), 1, timeout)
  const missing = { context: { error: timeout }, event: check(err(timeout)) }
  expect(() => bundle.evaluateRuleset("decide", missing)).toThrow(TypeError)
  expect(() => aot.evalRule_decideWithTrace!(missing)).toThrow(TypeError)
})

const getterSource = `
${collections}
error Bad(x: number)
error Wrapped(cause: Bad)
error Maybe(value: Option<number>)
error Many(xs: number[])
machine M {
  events { GO(error: unknown) }
  ruleset ok(event: GO) -> number {
    | event.error is Bad(n) => n
    | event.error is Wrapped(cause: Bad(x: n)) => n
    | event.error is Maybe(Option.Some(n)) => n
    | event.error is Many(_) => 2
    | event.error is Mixed(_) => 2
    | event.error is Dict(_) => 2
    | event.error is Unique(_) => 2
    | event.error is Lookup(_) => 2
    _ => 0
  }
}`

test("error patterns bind the verified value once per arm in live and v6", async () => {
  const live = await loadLiveRules(getterSource)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const aot = await compileFixture<{
    evalRule_okWithTrace(input: LiveEvalInput): { value: unknown }
  }>(getterSource, "rules")
  for (const run of [
    (input: LiveEvalInput) => live.bundle.evaluateRuleset("ok", input),
    (input: LiveEvalInput) => aot.evalRule_okWithTrace(input),
  ]) {
    let tags = 0
    const value = {
      _adt: "Option",
      get _tag() {
        return ++tags === 1 ? "Some" : "None"
      },
      value: 3,
    }
    expect
      .soft(run({ context: {}, event: { type: "GO", error: { _tag: "Maybe", value } } }).value)
      .toBe(3)
    expect.soft(tags).toBe(1)
    for (const nested of [false, true]) {
      let reads = 0
      const bad = {
        _tag: "Bad",
        get x() {
          return ++reads === 1 ? 1 : "wrong"
        },
      }
      const error = nested ? { _tag: "Wrapped", cause: bad } : bad
      const input = { context: {}, event: { type: "GO", error } }
      expect.soft(run(input).value).toBe(1)
      expect.soft(reads).toBe(1)
      expect.soft(run(input).value).toBe(0)
    }
  }
})

test("live, Pure and Effect share leaf reads and check fields after a mutual cycle", async ({
  onTestFinished,
}) => {
  const model = `error Leaf(code: number)
    error Head(next: Tail, leaf: Leaf)
    error Tail(back: Head | null, details: Leaf[])
    machine Probe {
      events { GO(error: unknown) }
      ruleset inspect(event: GO) -> number { event.error is Head(leaf: Leaf(n)) => n _ => -1 }
    }`
  const live = await loadLiveRules(model)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const dest = await compileDualFixture(model, onTestFinished)
  const generated = ["index", "effect"].map(
    (name) =>
      createRequire(import.meta.url)(join(dest, "src", name + ".js")).rulesProbe
        .evalRule_inspectWithTrace as (input: LiveEvalInput) => unknown,
  )
  for (const run of [
    (input: LiveEvalInput) => live.bundle.evaluateRuleset("inspect", input),
    ...generated,
  ]) {
    let reads = 0
    const leaf = {
      _tag: "Leaf",
      get code() {
        reads++
        return 7
      },
    }
    const tail: { _tag: string; back: unknown; details: unknown[] } = {
      _tag: "Tail",
      back: null,
      details: [leaf],
    }
    const error = { _tag: "Head", next: tail, leaf }
    tail.back = error
    const input = { context: {}, event: { type: "GO", error } }
    expect(run(input)).toMatchObject({
      value: 7,
      matchedArms: [{ ruleId: "inspect#0", bindings: { n: 7 }, result: 7 }],
    })
    expect(reads).toBe(1)
    const miss = { value: -1, matchedArms: [{ ruleId: "inspect#1", bindings: {}, result: -1 }] }
    tail.details.push({ _tag: "Leaf", code: "bad" })
    expect(run(input)).toMatchObject(miss)
    expect(reads).toBe(2)
    tail.details = []
    tail.back = tail
    expect(run(input)).toMatchObject(miss)
  }
}, 30000)

test("live error guards stop reading payload elements at the step limit", async () => {
  const live = await loadLiveRules(getterSource, { maxSteps: 30 })
  assert(live.ok)
  let reads = 0
  const xs = Array.from({ length: 100 }, () => 1)
  Object.defineProperty(xs, 99, {
    get() {
      reads++
      return 1
    },
  })
  expect(() =>
    live.bundle.evaluateRuleset("ok", {
      context: {},
      event: { type: "GO", error: { _tag: "Many", xs } },
    }),
  ).toThrow(RuleStepLimitError)
  expect(reads).toBe(0)
})

test("live and v6 cache array indices across unions and stop at invalid entries", async () => {
  const live = await loadLiveRules(getterSource)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const aot = await compileFixture<{
    evalRule_okWithTrace(input: LiveEvalInput): { value: unknown }
  }>(getterSource, "rules")
  for (const run of [
    (input: LiveEvalInput) => live.bundle.evaluateRuleset("ok", input),
    (input: LiveEvalInput) => aot.evalRule_okWithTrace(input),
  ]) {
    function check(_tag: string, xs: unknown) {
      return run({ context: {}, event: { type: "GO", error: { _tag, xs } } }).value
    }
    let reads = 0
    const xs = ["a", "b"]
    Object.defineProperty(xs, 1, {
      get() {
        return ++reads === 1 ? "b" : 3
      },
    })
    expect.soft(check("Mixed", xs)).toBe(2)
    expect.soft(reads).toBe(1)
    function fail(): never {
      throw new Error("read past invalid entry")
    }
    expect.soft(check("Many", Object.defineProperty(["bad", 1], 1, { get: fail }))).toBe(0)
    expect
      .soft(
        check("Dict", {
          a: "bad",
          get b() {
            return fail()
          },
        }),
      )
      .toBe(0)
    const set = Object.assign(new Set(), {
      *[Symbol.iterator]() {
        yield "bad"
        fail()
      },
    })
    const map = Object.assign(new Map(), {
      *[Symbol.iterator]() {
        yield ["a", "bad"]
        fail()
      },
    })
    expect.soft(check("Unique", set)).toBe(0)
    expect.soft(check("Lookup", map)).toBe(0)
  }
})
