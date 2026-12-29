import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { comparable } from "./trace-comparison.js"
import { compileFixture } from "./compile-fixture.js"
import { compileDualFixture } from "./dual-fixture.js"
import { assert, expect, test } from "vite-plus/test"
import {
  outlineStatechartSource,
  loadLiveRules,
  RuleInputError,
  type LiveEvalInput,
} from "../src/browser.js"

const source = `machine Presence {
  events { A(x: number) B(x: number) STOP }
  internalEvents { SECRET(x: number) }
  facts { shared = 1 }
  facts(event: A) { raw = event.x }
  facts(event: Option<A | B | SECRET>) { positive = event is Option.Some(e) if e.x > 0 }
  facts(event: Option<A>) { narrow = facts.positive }
  facts(event: Option<SECRET>) { hidden = true }
  ruleset common { _ => facts.shared }
  ruleset plain(event: A) { _ => facts.raw }
  ruleset firstTest(event: Option<A | B | SECRET>) {
    Some(event) if facts.positive => event.x
    | None => -1
    | Some(_) => 0
  }
  ruleset list(event: Option<A>) strategy collect -> number[] {
    Some({x}) if x > 0 => x
    | Some(_) => 0
    | None => -1
  }
  ruleset total(event: Option<A>) strategy sum { None => 0 | Some({x}) if x > 0 => x }
  ruleset peak(event: Option<A>) strategy max { Some({x}) if x < 0 => x | None => -1 }
  ruleset hits(event: Option<A>) strategy count { Some({x}) if x > 0 | Some(_) | None }
  ruleset secret(event: Option<SECRET>) { Some(_) => true | None => false }
}`
const context = {}
const none = { _adt: "Option", _tag: "None" } as const
const some = (value: unknown) => ({ _adt: "Option", _tag: "Some", value }) as const
const a = { type: "A", x: 3 }

async function load(text = source) {
  const result = await loadLiveRules(text)
  assert(result.ok, JSON.stringify(result.diagnostics))
  return result.bundle
}

test("raw, omitted, explicitly absent and present events select distinct tables and fact views", async () => {
  const live = await load()
  expect(live.rulesetNames).not.toContain("secret")
  expect(live.factNames).not.toContain("hidden")
  expect(live.evaluateAll({ context })).toMatchObject({
    ok: true,
    results: { common: { value: 1 } },
    skipped: {
      firstTest: {
        reason: "missing-event",
        expected: ["Option.Some(A)", "Option.Some(B)", "Option.None"],
      },
    },
  })
  expect(live.evaluateAll({ context, event: a })).toMatchObject({
    ok: true,
    results: { plain: { value: 3 } },
    skipped: { firstTest: { reason: "domain-mismatch" } },
  })
  const absent = live.evaluateAll({ context, event: none })
  expect(absent).toMatchObject({
    ok: true,
    results: {
      firstTest: {
        value: -1,
        matchedArms: [{ ruleId: "firstTest#1", bindings: {}, wildcard: false }],
      },
      list: { value: [-1] },
      total: { value: 0 },
      peak: { value: -1 },
      hits: { value: 1 },
    },
    skipped: { plain: { actual: "Option.None" } },
  })
  expect(absent.results.secret).toBeUndefined()
  expect(absent.facts).toEqual({ shared: 1, positive: false, narrow: false })
  expect(live.evaluateFacts({ context, event: none })).toEqual(absent.facts)
  expect(live.evaluateFacts({ context, event: a })).toEqual({ shared: 1, raw: 3 })
  const present = live.evaluateAll({ context, event: some(a) })
  expect(present).toMatchObject({
    ok: true,
    results: {
      firstTest: { value: 3, matchedArms: [{ ruleId: "firstTest#0", bindings: { event: a } }] },
      list: {
        value: [3, 0],
        matchedArms: [
          { ruleId: "list#0", bindings: { x: 3 } },
          { ruleId: "list#1", bindings: {} },
        ],
      },
      total: { value: 3 },
      peak: { value: 0, matchedArms: [] },
      hits: { value: 2 },
    },
  })
  expect(present.results.firstTest?.facts).toEqual({ shared: 1, positive: true })
  expect(present.results.list?.facts).toEqual({ shared: 1, positive: true, narrow: true })
  for (const input of [
    { context },
    { context, event: a },
    { context, event: some({ type: "STOP" }) },
  ]) {
    expect(() => live.evaluateRuleset("firstTest", input)).toThrow(RuleInputError)
    expect(live.reportRuleset("firstTest", input)).toMatchObject({
      ok: false,
      results: {},
      facts: {},
    })
  }
})

test("the envelope, discriminant and matching payload are read once and bad inputs fail atomically", async () => {
  const live = await load()
  const reads: string[] = []
  const read = (k: string) => {
    reads.push(k)
  }
  const result = live.evaluateAll({
    context,
    get event() {
      read("event")
      return {
        get _adt() {
          read("_adt")
          return "Option"
        },
        get _tag() {
          read("_tag")
          return "Some"
        },
        get value() {
          read("value")
          return {
            get type() {
              read("type")
              return "A"
            },
            get x() {
              read("x")
              return 3
            },
          }
        },
      }
    },
  })
  expect(result.ok).toBe(true)
  expect(reads).toEqual(["event", "_adt", "_tag", "value", "type", "x"])
  const unused = {
    type: "STOP",
    get x() {
      throw Error("skipped")
    },
  }
  expect(live.evaluateAll({ context, event: some(unused) })).toMatchObject({
    ok: true,
    skipped: { firstTest: { reason: "domain-mismatch" } },
  })
  expect(
    live.evaluateAll({
      context,
      event: {
        ...a,
        get _tag() {
          throw Error("raw")
        },
      },
    }).ok,
  ).toBe(true)
  const invalid: [unknown, string][] = [
    [undefined, "event.type"],
    [null, "event.type"],
    [{}, "event._adt"],
    [{ _tag: "None" }, "event._adt"],
    [{ ...none, value: undefined }, "event.value"],
    [{ ...none, _tag: "Bad" }, "event._tag"],
    [{ ...none, _tag: "Some" }, "event.value"],
    [some({}), "event.value.type"],
    [some({ type: "SECRET", x: 2 }), "event.value.type"],
    [some({ type: "unknown" }), "event.value.type"],
    [{ type: "Option.None" }, "event.type"],
    [some(none), "event.value.type"],
    [some({ type: "A" }), "event.value.x"],
    [some({ type: "A", x: Infinity }), "event.value.x"],
  ]
  for (const [event, path] of invalid)
    expect(live.evaluateAll({ context, event } as LiveEvalInput)).toMatchObject({
      ok: false,
      results: {},
      facts: {},
      skipped: {},
      inputError: { path },
    })
})

test("empty optional fact blocks alone do not open a new machine input", async () => {
  const model =
    "machine Empty { events { A } facts(event: Option<A>) {} ruleset plain { _ => false } }"
  const live = await load(model)
  const generated = await compileFixture<Pick<typeof live, "evaluateAll">>(model, "rules")
  for (const engine of [live, generated])
    expect(engine.evaluateAll({ context, event: none })).toMatchObject({
      ok: false,
      inputError: { path: "event.type" },
    })
})

test("the structural reader shares the inner event snapshot with an aliased business argument", async () => {
  const live = await load(`type Detail = { n: number }
  machine Alias {
    events { A(detail: Detail) }
    ruleset check(event: Option<A>, detail: Detail) {
      Some({ detail: { n } }) => n + detail.n
      | Some(_) => -1
      | None => 0
    }
  }`)
  let reads = 0
  const detail = {
    get n() {
      return ++reads
    },
  }
  expect(
    live.evaluateRuleset("check", { context, event: some({ type: "A", detail }), arg: detail }),
  ).toMatchObject({ value: 2, matchedArms: [{ bindings: { n: 1 } }] })
  expect(reads).toBe(1)
  expect(live.evaluateAll({ context, event: some({ type: "A", detail: {} }) })).toMatchObject({
    ok: false,
    inputError: { path: "event.value.detail.n", actual: "Option.Some(A)" },
  })
  expect(live.evaluateAll({ context, event: none })).toMatchObject({
    ok: false,
    inputError: { path: "args.check", actual: "Option.None" },
  })
  expect(
    live.evaluateAll({
      context,
      get args(): never {
        throw Error("skipped")
      },
    }).ok,
  ).toBe(true)
})
test("generated standalone rules and zero-eval agree on visible evidence and dispatch errors", async () => {
  const live = await load()
  const generated = await compileFixture<Pick<typeof live, "evaluateAll">>(source, "rules")
  const inputs = [
    { context },
    ...[
      a,
      none,
      some(a),
      some({ ...a, x: 0 }),
      some({ ...a, x: -4 }),
      some({ type: "B", x: 0 }),
      some({ type: "STOP" }),
      some({ type: "SECRET" }),
      some({ type: "A", x: "bad" }),
      some({}),
      { ...none, value: a },
    ].map((event) => ({ context, event })),
  ]
  for (const input of inputs) {
    const expected = live.evaluateAll(input)
    const actual = generated.evaluateAll(input)
    expect(actual.ok).toBe(expected.ok)
    expect(actual.facts).toEqual(expected.facts)
    expect(actual.skipped).toEqual(expected.skipped)
    expect(actual.inputError?.path).toBe(expected.inputError?.path)
    expect(Object.keys(actual.results)).toEqual(Object.keys(expected.results))
    for (const [name, result] of Object.entries(expected.results))
      expect(actual.results[name]).toEqual(comparable(result))
  }
})

const example = readFileSync(
  new URL("../../../examples/models/features/optional-events.sc", import.meta.url),
  "utf8",
)
const guarded = `machine Guarded {
  context { result: number = 0 }
  output: number
  events { GO(n: number) TRY(n: number) }
  facts(event: GO | TRY) { twice = event.n * 2 }
  facts(event: Option<GO | TRY>) { absent = event is Option.None }
  ruleset positive(event: Option<GO | TRY>, min: number) {
    Some({n}) if n >= min => true
    | Some(_) => false
    | None => facts.absent
  }
  initial Waiting
  state Waiting {
    on GO [ruleset positive(Option.Some(event), 1)] -> Route
    on TRY -> match positive(Option.None, 1) {
      true => Good assign {result = facts.twice}
      | false => Failed
    }
    on GO -> Failed
    after 100ms [ruleset positive(Option.None, 1)] -> Expired
    after 100ms -> Failed
  }
  choice Route {
    match positive(Option.Some(event), 1) {
      true => Good assign {result = facts.twice}
      | false => Failed
    }
  }
  final Good output ctx.result
  final Failed output -1
  final Expired output 0
}`

test("the runnable example exposes an optional domain without adding any host slot", async () => {
  const outline = await outlineStatechartSource(example)
  expect(outline.diagnostics).toEqual([])
  expect(outline.machines[0]).toMatchObject({
    optionalEventFacts: ["valid"],
    factDomains: { valid: ["BID", "REVISE"] },
    rulesets: [
      {
        name: "settle",
        optionalEvent: true,
        eventDomain: ["BID", "REVISE"],
        parameter: { name: "reserve", type: "number" },
        returnType: "number",
        hasWildcard: false,
      },
    ],
    contracts: { slots: [] },
  })
})

const nested = `machine Nested {
  events { OPEN(x: number, pack: Option<number>) EMPTY }
  facts(event: Option<OPEN | EMPTY>) { full = event another = facts.full }
  ruleset unwrap(event: Option<OPEN>, x: number) {
    Some({x,pack: Option.Some(n)}) if n >= 0 => x + n
    | Some(event) if facts.another is Option.Some(e) if e.x > 0 => event.x
    | None => x
    | Some(_) => x
  }
  ruleset field(event: Option<OPEN | EMPTY>) -> number {
    Some({x}) if x is number => x
    | Some(_) => -1
    | None => 0
  }
}`

test("only pattern bindings shadow a parameter, and only in the matched arm", async () => {
  const live = await load(nested)
  const input = { context, args: { unwrap: 90 } }
  const bid = { type: "OPEN", x: 4, pack: some(2) }
  for (const engine of [
    live,
    await compileFixture<Pick<typeof live, "evaluateAll">>(nested, "rules"),
  ]) {
    expect(engine.evaluateAll({ ...input, event: some(bid) })).toMatchObject({
      ok: true,
      results: {
        unwrap: { value: 6, matchedArms: [{ bindings: { x: 4, n: 2 } }] },
        field: { value: 4 },
      },
    })
    expect(engine.evaluateAll({ ...input, event: some({ ...bid, pack: none }) })).toMatchObject({
      ok: true,
      results: {
        unwrap: { value: 4, matchedArms: [{ bindings: { event: { type: "OPEN", x: 4 } } }] },
      },
    })
    expect(engine.evaluateAll({ ...input, event: none })).toMatchObject({
      ok: true,
      results: { unwrap: { value: 90, matchedArms: [{ bindings: {} }] }, field: { value: 0 } },
    })
    expect(engine.evaluateAll({ context, event: some({ type: "EMPTY" }) })).toMatchObject({
      ok: true,
      results: { field: { value: -1 } },
      skipped: { unwrap: { actual: "Option.Some(EMPTY)" } },
    })
  }
})

const open = `machine OpenBid {
  events { BID(amount: number) KEEP(note: string) }
  ruleset amount(event: Option<BID | KEEP>) -> number {
    Some({amount}) if amount is number and amount > 0 => amount
    | Some(event) if event.type == "KEEP" => -1
    | Some(_) => 0
    | None => -2
  }
  ruleset repeat(event: Option<KEEP | BID>) -> number {
    Some({amount}) if amount is number => amount
    | Some(_) => -1
    | None => -2
  }
  ruleset tag(event: Option<BID | KEEP>) -> string { Some(e) => e.type | None => "empty" }
  ruleset bidOnly(event: Option<BID | KEEP>) -> number {
    Some({amount}) if amount is number and (event is Option.Some(e) if e.type == "BID") => amount
    | Some(_) => -1
    | None => -2
  }
  output: boolean
  initial Wait
  state Wait {
    on BID | KEEP -> match amount(Option.Some(event)) { 9 => Won | _ => Lost }
  }
  final Won output true
  final Lost output false
}`

test("open event unions retain peer keys lazily and read them once across optional tables", async () => {
  const live = await load(open)
  const built = await compileFixture<
    Pick<typeof live, "evaluateAll"> & {
      reportRule_tag: (input: LiveEvalInput) => unknown
    }
  >(open, "rules")
  for (const engine of [live, built]) {
    let reads = 0
    const keep = {
      type: "KEEP",
      note: "ok",
      get amount() {
        return 9 * ++reads
      },
      get unused() {
        throw Error("undeclared")
      },
    }
    const input = { context, event: some(keep) }
    const report =
      "reportRuleset" in engine ? engine.reportRuleset("tag", input) : engine.reportRule_tag(input)
    expect(report).toMatchObject({ ok: true, results: { tag: { value: "KEEP" } } })
    expect(JSON.stringify(report)).not.toContain('"amount"')
    expect(reads).toBe(0)
    expect(engine.evaluateAll({ context, event: some(keep) })).toMatchObject({
      ok: true,
      results: { amount: { value: 9 }, repeat: { value: 9 }, bidOnly: { value: -1 } },
    })
    expect(reads).toBe(1)
    expect(engine.evaluateAll({ context, event: some({ type: "BID", amount: 9 }) })).toMatchObject({
      ok: true,
      results: { bidOnly: { value: 9 } },
    })
    expect(
      engine.evaluateAll({ context, event: some({ type: "KEEP", note: "ok" }) }),
    ).toMatchObject({
      ok: true,
      results: { amount: { value: -1 }, repeat: { value: -1 } },
    })
    expect(engine.evaluateAll({ context, event: some({ type: "KEEP", amount: 9 }) })).toMatchObject(
      {
        ok: false,
        inputError: { path: "event.value.note" },
      },
    )
  }
})

test("nested open fields are shared by optional facts and patterns without reading foreign getters", async () => {
  const source = `type Item = { amount: number }
  type Memo = { note: string }
  machine Entries {
    events { BID(row: Item) KEEP(row: Memo) }
    facts(event: Option<BID | KEEP>) { valid = event is Option.Some({ row: { amount } }) if amount is number }
    ruleset read(event: Option<BID | KEEP>) -> number {
      Some({row: {amount}}) if amount is number => amount
      | Some(_) => 0
      | None => -1
    }
  }`
  const live = await load(source)
  for (const engine of [
    live,
    await compileFixture<Pick<typeof live, "evaluateAll">>(source, "rules"),
  ]) {
    let reads = 0
    const row = {
      note: "open",
      get amount() {
        return ++reads
      },
      get other() {
        throw Error("foreign")
      },
    }
    expect(engine.evaluateAll({ context, event: some({ type: "KEEP", row }) })).toMatchObject({
      ok: true,
      results: { read: { value: 1, facts: { valid: true } } },
    })
    expect(reads).toBe(1)
  }
})

test("strict TS checks domain visibility and both actor targets handle explicit Some and None", async ({
  onTestFinished,
}) => {
  const dest = await compileDualFixture(
    [source, example, guarded, nested, open].join("\n"),
    onTestFinished,
    readFileSync(new URL("./optional-event-consumer.mts.txt", import.meta.url), "utf8"),
  )
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)

const identity = `type Amount = { n:number }
machine Identity {
  events { A(n:number) }
  ruleset same(event: Option<A>, other: Option<Amount>) {
    Some(_) if event == other => true | Some(_) => false | None => false
  }
  ruleset absent(event: Option<A>) {
    Some(_) => false | None => true
  }
}`
test("the wrapper and payload retain caller identities across argument snapshots", async () => {
  const bundle = await load(identity)
  const aot = await compileFixture<Pick<typeof bundle, "evaluateAll">>(identity, "rules")
  for (const engine of [bundle, aot]) {
    const log: string[] = []
    const value = {
      type: "A",
      get n() {
        log.push("n")
        return 1
      },
    }
    const option = {
      get _tag() {
        log.push("tag")
        return "Some"
      },
      get _adt() {
        log.push("adt")
        return "Option"
      },
      get value() {
        log.push("value")
        return value
      },
    }
    const run = (other: object) =>
      engine.evaluateAll({ context, event: option, args: { same: other } })
    expect(run(option)).toMatchObject({ ok: true, results: { same: { value: true } } })
    expect(log).toEqual(["adt", "tag", "value", "n"])
    log.length = 0
    expect(run(some(value))).toMatchObject({ ok: true, results: { same: { value: false } } })
    expect(log).toEqual(["adt", "tag", "value", "n"])
  }
})
test("arm heads do not steal nominal constructors or ordinary predicate calls", async () => {
  const constructors = `error Some(reason: string)
    error None
    machine Reuse {
      events { A }
      ruleset classify(event: Option<A>) -> Some | None {
        Some(_) => Some("here") | None => None()
      }
    }`
  const calls = `machine Reuse {
    events { Option }
    predicate Some(n: number) { n > 0 }
    ruleset classify(event: Option<Option>) {
      Some(e) if Some(1) => e.type
      | Some(_) => "bad"
      | None => "none"
    }
    ruleset ordinary(event: Option) { Some(1) => "raw" | _ => "other" }
  }`
  for (const model of [constructors, calls]) {
    const live = await load(model)
    const aot = await compileFixture<Pick<typeof live, "evaluateAll">>(model, "rules")
    for (const engine of [live, aot]) {
      const event = { type: model === calls ? "Option" : "A" }
      const value = engine.evaluateAll({ context, event: some(event) }).results.classify?.value
      expect(value).toEqual(model === calls ? "Option" : { _tag: "Some", reason: "here" })
      expect(engine.evaluateAll({ context, event: none }).results.classify?.value).toEqual(
        model === calls ? "none" : { _tag: "None" },
      )
      if (model === calls)
        expect(engine.evaluateAll({ context, event }).results.ordinary?.value).toBe("raw")
    }
  }
})
