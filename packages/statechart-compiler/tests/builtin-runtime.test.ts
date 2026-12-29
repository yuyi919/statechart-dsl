import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, type LiveEvalInput } from "../src/browser.js"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"
import { compileFixture } from "./compile-fixture.js"
import { compileDualFixture } from "./dual-fixture.js"

type Trace = {
  value: unknown
  matchedArms: readonly { result: unknown; bindings: unknown }[]
}

async function evaluators(source: string) {
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const { bundle } = live
  const aot = await compileFixture<Record<string, (input: LiveEvalInput) => Trace>>(source, "rules")
  return [
    (rule: string, input: LiveEvalInput) => bundle.evaluateRuleset(rule, input),
    (rule: string, input: LiveEvalInput) => aot[`evalRule_${rule}WithTrace`]!(input),
  ]
}

function check(trace: Trace, rule: string, armIndex: number, value: unknown, bindings?: object) {
  expect(trace).toMatchObject({
    ruleset: rule,
    strategy: "first",
    matchedArms: [{ armIndex, ruleId: `${rule}#${armIndex}`, wildcard: bindings === undefined }],
  })
  expect(trace.value).toStrictEqual(value)
  expect(trace.matchedArms[0]?.result).toStrictEqual(value)
  expect(trace.matchedArms[0]?.bindings).toEqual(bindings ?? {})
}

const none = { _adt: "Option", _tag: "None" }
const some = (value: unknown) => ({ _adt: "Option", _tag: "Some", value })
const ok = (value: unknown) => ({ _adt: "Result", _tag: "Ok", value })
const err = (error: unknown) => ({ _adt: "Result", _tag: "Err", error })

test("Option aliases preserve nested payloads, is bindings and missing value semantics", async () => {
  const source = `
type Count = Option<number>
type Maybe = number | undefined
type Loose = Option<Maybe>
machine Probe {
  events { A(n: number, count: Count) B }
  ruleset wrap(event: A | B) -> Count { _ => Option.Some(event.n) }
  ruleset loose(event: A | B) -> Loose { _ => Option.Some(event.n) }
  ruleset inspect(event: A | B) -> Option<Count> {
    | event.count is Option.Some(n) where n >= 0 => Option.Some(Option.Some(n))
    | event.count is Option.None => Option.Some(Option.None)
    _ => Option.None
  }
  initial Idle
  state Idle { on A -> Idle on B -> Idle }
}`
  for (const run of await evaluators(source)) {
    const inspect = (count: unknown) =>
      run("inspect", { context: {}, event: { type: "A", n: 0, count } })
    check(inspect(some(0)), "inspect", 0, some(some(0)), { n: 0 })
    check(inspect(none), "inspect", 1, some(none), {})
    check(inspect(some(-1)), "inspect", 2, none)
    expect(() => inspect({ ...some(1), _adt: "Other" })).toThrow(/event.count/)
    const missing = { context: {}, event: { type: "B" } }
    expect(() => run("wrap", missing)).toThrow(
      new TypeError("Missing required value: wrap#0 event.n"),
    )
    check(run("loose", missing), "loose", 0, some(undefined))
  }
})

test("Result checks each argument's instantiated type, including inside optional containers", async () => {
  const source = `
type Maybe = number | undefined
type Success = Result<Maybe, number>
type Failure = Result<number, Maybe>
type Nested = Option<number> | undefined
machine Probe {
  events { A(n: number) B }
  ruleset requiredOk(event: A | B) -> Failure { _ => Result.Ok(event.n) }
  ruleset requiredErr(event: A | B) -> Success { _ => Result.Err(event.n) }
  ruleset nested(event: A | B) -> Result<Nested, string> { _ => Result.Ok(Option.Some(event.n)) }
  ruleset looseOk(event: A | B) -> Success { _ => Result.Ok(event.n) }
  ruleset looseErr(event: A | B) -> Failure { _ => Result.Err(event.n) }
  initial Idle
  state Idle { on A -> Idle on B -> Idle }
}`
  for (const run of await evaluators(source)) {
    const missing = { context: {}, event: { type: "B" } }
    for (const rule of ["requiredOk", "requiredErr", "nested"]) {
      expect(() => run(rule, missing)).toThrow(
        new TypeError(`Missing required value: ${rule}#0 event.n`),
      )
    }
    check(run("looseOk", missing), "looseOk", 0, ok(undefined))
    check(run("looseErr", missing), "looseErr", 0, err(undefined))
    check(run("nested", { context: {}, event: { type: "A", n: 0 } }), "nested", 0, ok(some(0)))
  }
})

const route = `
newtype Ticket = string
type Lookup = Option<Ticket>
type Reply = Result<Lookup, string>
machine Route {
  context { selected: string = "T" }
  events { START NEXT CHECK(reply: Reply) }
  actions { log(item: Option<string>, reply: Result<string, string>) }
  ruleset decide -> Reply {
    | ctx.selected == "" => Result.Err("declined")
    | ctx.selected == "missing" => Result.Ok(Option.None)
    _ => Result.Ok(Option.Some(Ticket(ctx.selected)))
  }
  ruleset inspect(event: CHECK) -> string {
    | event.reply is Result.Ok(Option.Some(Ticket(id))) => id
    | event.reply is Result.Err(error: reason) => reason
    _ => "miss"
  }
  initial Idle
  state Idle {
    on CHECK -> Idle
    on START -> match decide {
      | Result.Err(reason) => Failed(reason)
      | Result.Ok(Option.None) => Idle
      | Result.Ok(Option.Some(Ticket(id))) => Ready(id) assign { selected = "" }
          / log(Option.Some(id), Result.Ok(id)), log(Option.None, Result.Err("missing"))
    }
  }
  state Ready(ticket: string) { on NEXT -> Choose }
  choice Choose {
    match decide {
      | Result.Ok(Option.None) => Idle
      | Result.Ok(Option.Some(Ticket(id))) => Ready(id)
      | Result.Err(reason) => Failed(reason) assign { selected = reason }
    }
  }
  state Failed(message: string) {}
}`

test("live and v6 agree on match and choice selector traces and nested Result bindings", async () => {
  for (const run of await evaluators(route)) {
    const decide = (selected: string) =>
      run("decide", { context: { selected }, event: { type: "START" } })
    const inspect = (reply: unknown) =>
      run("inspect", { context: { selected: "T" }, event: { type: "CHECK", reply } })
    const found = ok(some({ _tag: "Ticket", value: "T" }))
    check(decide("T"), "decide", 2, found)
    check(decide("missing"), "decide", 1, ok(none), {})
    check(decide(""), "decide", 0, err("declined"), {})
    check(inspect(found), "inspect", 0, "T", { id: "T" })
    check(inspect(err("declined")), "inspect", 1, "declined", { reason: "declined" })
    check(inspect(ok(none)), "inspect", 2, "miss")
    expect(() => inspect({ ...err("other"), _adt: "Other" })).toThrow(/event.reply/)
  }
})

test("a v6 actor evaluates the selector once per match and choice and routes Err as data", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".builtin-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "route.sc")
  writeFileSync(source, route)
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  writeFileSync(join(stage, "route.mts"), emitSource(compileModuleIR(doc!.parseResult.value)))
  writeFileSync(
    join(stage, "consumer.mts"),
    `
import assert from "node:assert/strict"
import { createActor } from "xstate"
import { implementRoute, rulesRoute } from "./route.mjs"

let calls = 0
const decide = rulesRoute.evalRule_decideWithTrace
rulesRoute.evalRule_decideWithTrace = (input) => {
  calls++
  return decide(input)
}
const seen: unknown[] = []
const actor = createActor(implementRoute({
  actions: { log: (item, reply) => { seen.push([item, reply]) } },
})).start()
assert.equal(calls, 0)
actor.send({ type: "START" })
assert.equal(calls, 1)
assert.deepEqual(seen, [
  [{ _adt: "Option", _tag: "Some", value: "T" }, { _adt: "Result", _tag: "Ok", value: "T" }],
  [{ _adt: "Option", _tag: "None" }, { _adt: "Result", _tag: "Err", error: "missing" }],
])
assert.equal(actor.getSnapshot().value, "Ready")
assert.equal(actor.getSnapshot().getInputs()["Route.Ready"]?.ticket, "T")
assert.equal(actor.getSnapshot().context.selected, "")
actor.send({ type: "NEXT" })
assert.equal(calls, 2)
assert.equal(actor.getSnapshot().value, "Failed")
assert.equal(actor.getSnapshot().getInputs()["Route.Failed"]?.message, "declined")
assert.equal(actor.getSnapshot().context.selected, "declined")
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

test("nullary variants are frozen constants, while serialized values match by tag", async ({
  onTestFinished,
}) => {
  const source = `data Mood { Calm Loud(n: number) }
  error Timeout
  machine M {
    context { mood: Mood = Mood.Calm }
    facts { same = Mood.Calm == Mood.Calm }
    ruleset calm -> Mood { _ => Mood.Calm }
    ruleset loud -> Mood { _ => Mood.Loud(1) }
    ruleset timeoutValue -> Timeout { _ => Timeout() }
    ruleset byRef -> boolean { _ => facts.same }
    ruleset pinned -> boolean { ctx.mood == Mood.Calm => true | _ => false }
    ruleset tagged -> boolean { ctx.mood is Mood.Calm => true | _ => false }
    initial Open
    final Open
  }`
  const dest = await compileDualFixture(source, onTestFinished)
  const load = (entry: string) => createRequire(import.meta.url)(join(dest, "src", entry + ".js"))
  const shared = load("rules")
  const input = { context: {} }
  for (const entry of ["index", "effect"]) {
    const target = load(entry)
    expect(target.Mood.Calm).toBe(shared.Mood.Calm)
    expect(target.rulesM.evalRule_calm(input)).toBe(shared.Mood.Calm)
    expect(Object.isFrozen(target.Mood.Calm)).toBe(true)
    expect(Reflect.set(target.Mood, "Calm", {})).toBe(false)
  }
  for (const run of await evaluators(source)) {
    const calm = run("calm", input).value
    expect(run("calm", input).value).toBe(calm)
    expect(run("calm", input).matchedArms[0]?.result).toBe(calm)
    expect(Object.isFrozen(calm)).toBe(true)
    expect(run("byRef", input).value).toBe(true)
    for (const mood of [calm, JSON.parse(JSON.stringify(calm))]) {
      const testInput = { context: { mood } }
      expect(run("pinned", testInput).value).toBe(mood === calm)
      expect(run("tagged", testInput).value).toBe(true)
    }
    for (const rule of ["loud", "timeoutValue"])
      expect(run(rule, input).value).not.toBe(run(rule, input).value)
  }
}, 30000)

test("None is a frozen singleton in comparisons and rule results", async () => {
  const source = `machine M {
    ruleset pick -> boolean { | Option.None == Option.None => true _ => false }
    ruleset empty -> Option<number> { _ => Option.None }
  }`
  for (const run of await evaluators(source)) {
    const input = { context: {} }
    expect.soft(run("pick", input).value).toBe(true)
    const first = run("empty", input).value
    expect.soft(first).toBe(run("empty", input).value)
    expect.soft(Object.isFrozen(first)).toBe(true)
  }
})

test.each([
  ["Readonly<Option<number | undefined>>", "Option.Some(event.n)", some(undefined)],
  ["Wrapped", "Result.Ok(Option.Some(event.n))", ok(some(undefined))],
  ["Batch", "Option.Some(event.n)", [some(undefined)]],
] as const)("missing values in %s respect the payload type", async (type, expression, expected) => {
  const source = `
  type Loose = Readonly<number | undefined>
  type Wrapped = Readonly<Result<Readonly<Option<Loose>>, string>>
  type Batch = Readonly<Option<number | undefined>[]>
  machine M {
    events { A(n:number) B }
    ruleset pick(event: A | B) ${type === "Batch" ? "strategy collect" : ""} -> ${type} { _ => ${expression} }
    initial Idle
    state Idle { on A -> Idle on B -> Idle }
  }`
  for (const run of await evaluators(source)) {
    const trace = run("pick", { context: {}, event: { type: "B" } })
    expect(trace.value).toStrictEqual(expected)
    expect(trace.matchedArms[0]?.result).toStrictEqual(
      Array.isArray(expected) ? expected[0] : expected,
    )
  }
})

test("constructor calls keep their dependencies when a pattern binds the same name", async () => {
  const source = `data D { X(n: number) }
  machine M {
    events { GO(v: D) }
    ruleset read(event: GO) -> unknown { event.v is D.X(Option) => Option.Some(Option) _ => 0 }
    initial A
    state A { on GO -> A }
  }`
  for (const run of await evaluators(source)) {
    const trace = run("read", {
      context: {},
      event: { type: "GO", v: { _adt: "D", _tag: "X", n: 7 } },
    })
    check(trace, "read", 0, some(7), { Option: 7 })
  }
})
