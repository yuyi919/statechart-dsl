import { loadLiveRules } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { emitPackageRules } from "../src/v6/rules.js"
import {
  compileMachineToXState,
  compileModuleIR,
  createStatechartServices,
  type Model,
} from "../src/index.js"

async function parse(source: string) {
  const doc = await parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(
    source,
    { validation: true },
  )
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  return {
    model: doc.parseResult.value,
    errors: doc.diagnostics?.filter((d) => d.severity === 1).map((d) => d.message),
  }
}

const declarations = `
error Timeout
error Declined(reason: string, code: number)
type Failure = Declined | Timeout
`

test("flat nominal guards validate own fields in order without a cycle or read cache", async () => {
  const source = `type Reason = string
    error Timeout
    error Declined(reason: Reason, code: number)
    machine Gate {
      events { CHECK(err: unknown) }
      ruleset late(event: CHECK) -> boolean { event.err is Timeout() => true _ => false }
    }`
  const { model, errors } = await parse(source)
  expect(errors).toEqual([])
  const { core, imports } = emitPackageRules(compileModuleIR(model))
  type Guard = { is: (value: unknown) => boolean }
  const { Timeout, Declined } = await compileFixture<{ Timeout: Guard; Declined: Guard }>(source)
  const timeout = { _tag: "Timeout" }
  expect(Timeout.is(timeout)).toBe(true)
  expect(Timeout.is(Object.create(timeout))).toBe(false)
  expect(Timeout.is(Object.assign(Object.create({ _adt: undefined }), timeout))).toBe(false)
  expect(Timeout.is({ ...timeout, _adt: undefined })).toBe(false)
  const reads: string[] = []
  const error = {
    get _tag() {
      reads.push("tag")
      return "Declined"
    },
    get reason(): unknown {
      reads.push("reason")
      return "limit"
    },
    get code() {
      reads.push("code")
      return 403
    },
  }
  expect(Declined.is(error)).toBe(true)
  expect(reads.splice(0)).toEqual(["tag", "reason", "code"])
  Object.defineProperty(error, "reason", { value: 42 })
  expect(Declined.is(error)).toBe(false)
  expect(reads).toEqual(["tag"])
  // Public event validation has its own graph checks, separate from the nominal guards.
  const guards = core.slice(core.indexOf("function $is$"), core.indexOf("const $rulesGate"))
  expect(guards).toContain("function $is$Declined")
  expect(guards + imports).not.toMatch(
    /new globalThis\.(?:Map|WeakMap|Set)\b|\$patternReads|\$field: unknown/,
  )
})

test("errors have their own module and machine IR and keep contextual identifiers", async () => {
  const { model, errors } = await parse(
    declarations +
      `machine M {
    error Local(error: string)
    context { error: Local = Local("bad") }
    events { GO(error: Failure) }
    internalEvents { INSPECT }
    actors { lookup: Promise<string> fails Failure }
    ruleset read(event: GO) -> string { event.error is Declined(reason: r) => r _ => ctx.error.error }
    ruleset detail(event: INSPECT) -> Local { _ => Local("missing") }
  }`,
  )
  expect(errors).toEqual([])
  const ir = compileModuleIR(model)
  expect(ir.types[0]).toMatchObject({ kind: "error", name: "Timeout", params: [] })
  expect(ir.machines[0]?.types[0]).toMatchObject({
    kind: "error",
    name: "Local",
    params: [{ name: "error" }],
  })
  const machine = model.machines[0]!
  const source = compileMachineToXState(machine)
  expect(source).not.toContain("export const Local")
  expect(source).not.toContain("evalRule_detail")
})

test.each(["_tag: string", "_adt: number", "x: string, x: number"])(
  "invalid payload %s",
  async (fields) => {
    expect((await parse(`error Bad(${fields}) machine M {}`)).errors).toContainEqual(
      expect.stringMatching(/Reserved|Duplicate/),
    )
  },
)

test.each(["Timeout", "Timeout(1)", "Declined()", 'Declined("limit",false)'])(
  "rejects invalid construction %s",
  async (value) => {
    expect(
      (await parse(declarations + `machine M { ruleset get -> Failure { _ => ${value} } }`)).errors,
    ).toContainEqual(expect.stringMatching(/expects|assignable|Timeout\(\)/))
  },
)

test.each([
  "actors { read: string fails Secret }",
  "actors { read: Promise<Envelope> }",
  "input { detail: Envelope }",
  "events { GO(x: Envelope) }",
  "emitted { GO(x: Envelope) }",
  "actions { log(x: Envelope) }",
  "guards { ok(x: Envelope) }",
  "output: Envelope",
])("private errors do not escape through %s", async (signature) => {
  const source = `machine M { type Causes = Secret | null
  data Box { Packed(errors: Causes[]) }
  type Envelope = Result<{ detail: Option<Box> }, string>
  ${signature} initial Done final Done ${signature.startsWith("output") ? 'output Result.Err("lost")' : ""} }`
  expect((await parse(source.replace("{", "{ error Secret "))).errors).toContainEqual(
    expect.stringMatching(/Secret.*module.*top.level/i),
  )
  expect((await parse("error Secret " + source)).errors).toEqual([])
})

test("nested errors distinguish bindings, partial matches and exhaustive patterns", async () => {
  const source =
    declarations +
    `machine M {
    context { current: Result<string,Failure> = Result.Err(Timeout()) }
    ruleset get -> Failure { ctx.current is Result.Err(Timeout) => Timeout _ => Timeout() }
    initial Route
    choice Route { match ctx.current {
      Result.Ok(_) => Done
      Result.Err(Declined("limit",_)) => Done
      Result.Err(Declined(reason: r)) => Hold(r)
      Result.Err(Timeout()) => Done
    }}
    state Hold(reason: string)
    final Done
  }`
  expect((await parse(source)).errors).toEqual([])
  expect((await parse(source.replace("Result.Err(Timeout()) => Done", ""))).errors).toContainEqual(
    expect.stringMatching(/Non-exhaustive/),
  )
  expect(
    (await parse(source.replace("Hold(reason: string)", "Hold(reason: number)"))).errors,
  ).toContainEqual(expect.stringMatching(/not assignable/))
})

test("a standalone nullary error pattern requires parentheses", async () => {
  const { errors } = await parse(`error Timeout machine M {
    context { error: Timeout = Timeout() }
    ruleset late -> boolean { ctx.error is Timeout => true _ => false }
  }`)
  expect(errors).toContainEqual(expect.stringMatching(/Pattern.*Timeout\(\)/))
})

test("live and generated matching reject malformed recursive and mapped error payloads", async () => {
  const source = `
    type Detail = { code: number, next?: Detail }
    type Keys = "debit" | "credit"
    type Reason = "offline" | "unknown"
    error Failed(detail: Detail, counts: Record<Keys,number>, reason: Exclude<Reason,"unknown">)
    machine M {
      events { GO(error: unknown) }
      ruleset ok(event: GO) -> boolean {
        event.error is Failed(reason: _) => true
        _ => false
      }
    }`
  const live = await loadLiveRules(source)
  if (!live.ok) throw new Error(JSON.stringify(live.diagnostics))
  const { rulesM } = await compileFixture<{ rulesM: { evalRule_ok: (input: unknown) => boolean } }>(
    source,
  )
  const valid = {
    _tag: "Failed",
    detail: { code: 1, next: { code: 2 } },
    counts: { debit: 1, credit: 0 },
    reason: "offline",
  }
  function check(error: unknown, expected: boolean) {
    const input = { context: {}, event: { type: "GO", error } }
    expect(live.ok && live.bundle.evaluateRuleset("ok", input).value).toBe(expected)
    expect(rulesM.evalRule_ok(input)).toBe(expected)
  }
  check(valid, true)
  check({ ...valid, reason: "unknown" }, false)
  check({ ...valid, counts: { debit: 1 } }, false)
  check({ ...valid, detail: { code: 1, next: { code: "bad" } } }, false)
  check(Object.assign(Object.create(valid), { _tag: "Failed", reason: "offline" }), false)
})

test.each(["message", "name"])("a custom error can declare a numeric %s field", async (field) => {
  const source = `error AppError(${field}: number)
  machine M {
    context { e: AppError = AppError(1) }
    ruleset msg -> number { _ => ctx.e.${field} }
  }`
  expect((await parse(source.replace("-> number", "-> string"))).errors).toContainEqual(
    expect.stringMatching(/not assignable/),
  )
  expect((await parse(source)).errors).toEqual([])
})

test("built-in Error still exposes string fields", async () => {
  const source = `machine M {
    events { FAIL(e: Error) }
    ruleset msg(event: FAIL) -> string { _ => event.e.message }
    ruleset kind(event: FAIL) -> string { _ => event.e.name }
  }`
  expect((await parse(source)).errors).toEqual([])
  expect((await parse(source.replace("-> string", "-> number"))).errors).toContainEqual(
    expect.stringMatching(/not assignable/),
  )
})

async function payloadGuards(type: string) {
  const source = `
    type Detail = { next?: Detail, code: number }
    type P = Promise<string>
    error Bad(x: ${type})
    machine M {
      events { GO(error: unknown) }
      ruleset ok(event: GO) -> boolean {
        event.error is Bad(_) => true
        _ => false
      }
    }`
  const live = await loadLiveRules(source)
  if (!live.ok) throw new Error(JSON.stringify(live.diagnostics))
  const { Bad, rulesM } = await compileFixture<{
    Bad: { is: (v: unknown) => boolean }
    rulesM: { evalRule_ok: (input: unknown) => boolean }
  }>(source)
  const input = (error: unknown) => ({ context: {}, event: { type: "GO", error } })
  return [
    Bad.is,
    (error: unknown) => rulesM.evalRule_ok(input(error)),
    (error: unknown) => live.bundle.evaluateRuleset("ok", input(error)).value,
  ]
}

test.each([
  ["Awaited<P>", "ok", true],
  ["Awaited<P>", Promise.resolve(3), false],
  ["Awaited<PromiseLike<P | number>>", "ok", true],
  ["Awaited<P | number>", 1, true],
  ['Exclude<string,"abc">', "abc", true],
  ['Extract<string,"abc">', "abc", false],
  ['Extract<"abc" | number,string>', "abc", true],
  ["Exclude<boolean,true>", false, true],
  ["Exclude<boolean,true>", true, false],
  ["Detail", { code: 1 }, true],
  ["Detail", { code: "bad" }, false],
] as const)("error guards respect %s for %j", async (type, value, expected) => {
  if (type === "Detail") Object.assign(value, { next: value })
  for (const guard of await payloadGuards(type))
    expect(guard({ _tag: "Bad", x: value })).toBe(expected)
})

test("live and generated guards read a nested payload once", async () => {
  for (const guard of await payloadGuards("{code:number}")) {
    let reads = 0
    expect(
      guard({
        _tag: "Bad",
        get x() {
          return ++reads === 1 ? { code: 1 } : null
        },
      }),
    ).toBe(true)
    expect(reads).toBe(1)
  }
})
