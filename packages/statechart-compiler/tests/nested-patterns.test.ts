import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, validateStatechartSource, type LiveEvalInput } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

async function errors(source: string) {
  return (await validateStatechartSource(source)).diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => d.message)
}
test("a literal payload does not cover an entire match variant", async () => {
  const source = `data Outcome { Fail(reason: string) }
 machine M {
 events { GO }
 ruleset decide -> Outcome { _ => Outcome.Fail("x") }
 initial A
 state A { on GO -> match decide { Outcome.Fail("x") => B } }
 final B
 }`
  expect(await errors(source)).toContainEqual(
    expect.stringMatching(/Non-exhaustive match.*Outcome.Fail/),
  )
})

const declarations = `
newtype Id = string
data Problem { Denied(id: Id) Expired }
data Retry { Later }
type Reason = Problem | Retry
data Reply { Err(reason: Reason) Ok }
type Answer = Reply
`

function router(kind: "match" | "choice", arms: string) {
  const start = kind === "match" ? "events { GO }" : ""
  const route = kind === "match" ? "state A { on GO -> match decide" : "choice A { match decide"
  return `${declarations}
 machine M {
   ${start}
   context { text: string = "" }
   ruleset decide -> Answer { _ => Reply.Ok }
   initial A
   ${route} { ${arms} } }
   final B
 }`
}

const branches = `
 Reply.Err(Problem.Denied(Id("x"))) => B
 Reply.Err(reason: Problem.Denied(id: Id(value: text))) => B assign { text = text }
 Reply.Err(Problem.Expired()) => B
 Reply.Err(Retry.Later) => B
 Reply.Ok => B
`

test.each(["match", "choice"] as const)(
  "%s specializes nested union payloads and validates local bindings",
  async (kind) => {
    expect(await errors(router(kind, branches))).toEqual([])
    for (const [from, to, expected] of [
      ["Reply.Err(Retry.Later) => B", "", /Non-exhaustive.*Reply.Err/],
      ['Id("x")', "Id(_) ", /Duplicate/],
      ["text = text", "text = text.nope", /Unknown field/],
      ["Id(value: text)", "text", /not assignable/],
      ["Retry.Later", "Reply.Ok", /cannot match/],
      ["Retry.Later", "Retry.Early", /Unknown constructor/],
      ["Retry.Later", "Timeout()", /Unknown constructor.*Timeout/],
      ["Problem.Expired()", "Problem.Expired(name)", /Unexpected argument/],
      ["Problem.Expired()", "Problem.Denied()", /expects 1/],
      ['Id("x")', "Id(1)", /cannot match/],
      ["id: Id", "missing: Id", /Unknown pattern field/],
      ["Reply.Ok => B", "_ => B Reply.Ok => B", /Unreachable/],
    ] as const)
      expect(await errors(router(kind, branches.replace(from, to))), to).toContainEqual(
        expect.stringMatching(expected),
      )
    expect(await errors(router(kind, "Reply.Err(Timeout) => B Reply.Ok => B"))).toEqual([])
  },
)

test("product coverage preserves correlations between fields", async () => {
  const source = router("choice", "Pair.Bits(true,true) => B Pair.Bits(false,false) => B")
    .replace("type Answer = Reply", "data Pair { Bits(a: boolean,b: boolean) } type Answer = Pair")
    .replace("=> Reply.Ok", "=> Pair.Bits(true,true)")
  expect(await errors(source)).toContainEqual(expect.stringMatching(/Non-exhaustive/))
  expect(
    await errors(source.replaceAll(",true) => B", ",_) => B").replace(",false) => B", ",_) => B")),
  ).toEqual([])
  expect(await errors(source.replace("Bits(true,true) =>", "Bits(x,x) =>"))).toContainEqual(
    expect.stringMatching(/Duplicate pattern binding 'x'/),
  )
})

test("is binds through aliases in where and direct results, never in failed or compound paths", async () => {
  const source = `${declarations}
 machine M {
   events { GO(packet: Answer) }
   ruleset read(event: GO) -> string {
     event.packet is Reply.Err(Problem.Denied(Id(name))) where name != "" => name
     _ => ""
   }
 }`
  expect(await errors(source)).toEqual([])
  for (const [from, to, expected] of [
    ["=> name", "=> name.nope", /Unknown field/],
    ["=> name", "=> Id(name)", /not assignable/],
    ['_ => ""', "_ => name", /unavailable.*name/],
    ['where name != ""', "or true", /unavailable.*name/],
    ['where name != ""', "where name.nope", /Unknown field/],
    ["Id(name)", "Id(name,name)", /Unexpected argument/],
  ] as const)
    expect(await errors(source.replace(from, to)), to).toContainEqual(
      expect.stringMatching(expected),
    )
})

test("diagnostics select the offending nested argument", async () => {
  const source = router("match", "Reply.Err(Problem.Denied(missing: a)) => B _ => B")
  const diagnostic = (await validateStatechartSource(source)).diagnostics.find((d) =>
    d.message.includes("Unknown pattern field"),
  )
  expect(diagnostic).toBeDefined()
  const { line, column, endColumn } = diagnostic!
  expect(source.split("\n")[line - 1]!.slice(column - 1, endColumn - 1)).toBe("missing")
})

test("a bare nested name binds the entire union even if a type has that name", async () => {
  const source = router("choice", "Reply.Err(Id) => B assign { text = Id } Reply.Ok => B")
  expect(await errors(source)).toContainEqual(expect.stringMatching(/Value 'Id' is not assignable/))
  expect(await errors(source.replace('text: string = ""', "text: Reason = Retry.Later"))).toEqual(
    [],
  )
})

test("recursive payloads need expansion only to the depth inspected by patterns", async () => {
  const source = router(
    "match",
    "List.Nil => B List.Cons(List.Nil) => B List.Cons(List.Cons(_)) => B",
  )
    .replace("type Answer = Reply", "data List { Nil Cons(tail: List) } type Answer = List")
    .replace("=> Reply.Ok", "=> List.Nil")
  expect(await errors(source)).toEqual([])
})

test.each(["event", "facts"])("is diagnoses invalid nested %s projections", async (root) => {
  const source = `${declarations}
  machine M {
    events { GO(packet: Answer) }
    facts(event: GO) { packet = event.packet }
    ruleset read(event: GO) -> string {
      ${root}.packet.bad is Reply.Err(Problem.Denied(Id(name))) => name
      _ => ""
    }
  }`
  expect(await errors(source)).toContain(`Unknown field '${root}.packet.bad'.`)
})

test("repeated record fields cannot establish exhaustive coverage", async () => {
  const source = `data Packet { Wrap(row: {flag: boolean}) }
    machine M {
      events { GO(packet: Packet) }
      ruleset decide(event: GO) -> Packet { _ => event.packet }
      initial A
      state A { on GO -> match decide(event) {
        Packet.Wrap({flag: true, flag: false}) => A
        Packet.Wrap({flag: false}) => A
      } }
    }`
  expect(await errors(source)).toContainEqual(
    expect.stringMatching(/Duplicate pattern field 'flag'/),
  )
})

test("live and v6 check each built-in payload once per match and read only needed values", async () => {
  // Exercise the matcher on raw host values independently of the public event validator.
  const source = `type Maybe = Option<number | undefined>
    machine Probe {
      input { reply: Result<Maybe, string> opt: Maybe }
      context { reply: Result<Maybe, string> = input.reply opt: Maybe = input.opt }
      ruleset nested -> boolean { ctx.reply is Result.Ok(Option.Some(_)) => true _ => false }
      ruleset read -> number | undefined { ctx.opt is Option.Some(n) => n _ => -1 }
      ruleset simple -> boolean { ctx.opt is Option.None or ctx.reply is Result.Err(_) => true _ => false }
    }`
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  type Trace = { value: unknown; matchedArms: readonly { ruleId: string; bindings: unknown }[] }
  const rules = await compileFixture<Record<string, (input: LiveEvalInput) => Trace>>(
    source,
    "rules",
  )
  const { bundle } = live
  for (const run of [
    (name: string, input: LiveEvalInput) => bundle.evaluateRuleset(name, input),
    (name: string, input: LiveEvalInput) => rules[`evalRule_${name}WithTrace`]!(input),
  ]) {
    const some = { _adt: "Option", _tag: "Some" }
    const ok = { _adt: "Result", _tag: "Ok" }
    const log: string[] = []
    function watch(shape: typeof some, value: unknown) {
      const field = shape._tag === "Err" ? "error" : "value"
      const obj = {
        ...shape,
        get [field]() {
          log.push("read " + shape._tag)
          return value
        },
      }
      return new Proxy(obj, {
        getOwnPropertyDescriptor(target, key) {
          if (key === field) log.push(shape._tag + "." + field)
          return Reflect.getOwnPropertyDescriptor(target, key)
        },
      })
    }
    for (const opt of [some, Object.assign(Object.create({ value: 7 }), some)]) {
      const input = { context: { opt, reply: { ...ok, value: opt } } }
      expect(run("nested", input).value).toBe(false)
      expect(run("read", input).value).toBe(-1)
    }
    const opt = watch(some, undefined)
    const reply = watch(ok, opt)
    const input = { context: { opt, reply } }
    expect(run("nested", input)).toMatchObject({
      value: true,
      matchedArms: [{ ruleId: "nested#0" }],
    })
    expect.soft(log.splice(0)).toEqual(["Ok.value", "read Ok", "Some.value"])
    const trace = run("read", input)
    expect(trace.value).toBeUndefined()
    expect(trace.matchedArms[0]?.bindings).toStrictEqual({ n: undefined })
    expect.soft(log.splice(0)).toEqual(["Some.value", "read Some"])

    const err = watch({ _adt: "Result", _tag: "Err" }, "denied")
    const context = {
      opt,
      get reply() {
        log.push("reply")
        return err
      },
    }
    expect(run("simple", { context }).value).toBe(true)
    context.opt = { _adt: "Option", _tag: "None" }
    expect(run("simple", { context }).value).toBe(true)
    expect(log).toEqual(["reply", "Err.error"])
  }
})

test.each([
  ["", "Option<Option<number>>", "Option.Some(Option.Some(x))", "Option", "Some", "Option"],
  [
    "newtype Id = number data Box { Wrap(value: Id) }",
    "Box",
    "Box.Wrap(Id(x))",
    "Box",
    "Wrap",
    "Id",
  ],
])(
  "%s %s binds the first payload read in live and v6",
  async (decl, type, pattern, owner, tag, inner) => {
    const source = `${decl}
    machine M {
      events { GO(v: ${type}) }
      ruleset read(event: GO) -> number { event.v is ${pattern} => x _ => 0 }
      initial A
      state A { on GO -> A }
    }`
    const live = await loadLiveRules(source)
    assert(live.ok, JSON.stringify(live.diagnostics))
    const aot = await compileFixture<{ evalRule_read(input: LiveEvalInput): number }>(
      source,
      "rules",
    )
    for (const run of [
      (input: LiveEvalInput) => live.bundle.evaluateRuleset("read", input).value,
      (input: LiveEvalInput) => aot.evalRule_read(input),
    ]) {
      let reads = 0
      const v = {
        _adt: owner,
        _tag: tag,
        get value() {
          if (++reads > 1) return { _adt: "Option", _tag: "None" }
          return inner === "Id"
            ? { _tag: "Id", value: 7 }
            : { _adt: "Option", _tag: "Some", value: 7 }
        },
      }
      expect({ result: run({ context: {}, event: { type: "GO", v } }), reads }).toEqual({
        result: 7,
        reads: 1,
      })
    }
  },
)
