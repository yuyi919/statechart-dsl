import { readFileSync } from "node:fs"
import { join } from "node:path"
import { assert, expect, test, vi } from "vite-plus/test"
import { createActor, type AnyStateMachine } from "xstate"
import { loadLiveRules, type LiveEvalInput, type LiveRuleEvaluation } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

type RuleModule = Record<string, (input: LiveEvalInput) => unknown>

test("distinguishes strategy keywords from names and field paths", async () => {
  const src = `machine Stats {
    context { first: number = 1 }
    events { GO(max: number) }
    facts { sum = ctx.first }
    ruleset strategy strategy first -> number { _ => facts.sum }
    ruleset collect(event: GO) strategy collect -> number[] {
      | event.type == "GO" => ctx.first
      | event.max > 0 => event.max
    }
    ruleset sum(event: GO) strategy sum -> number { | facts.sum > 0 => facts.sum | event.max > 0 => event.max }
    ruleset max(event: GO) strategy max -> number { | facts.sum > 0 => facts.sum | event.max > 0 => event.max }
  }`
  const live = await loadLiveRules(src)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const aot = await compileFixture<RuleModule>(src, "rules")
  const input = { context: { first: 3 }, event: { type: "GO", max: 7 } }
  const expected = { strategy: 3, collect: [3, 7], sum: 10, max: 7 }
  for (const [name, value] of Object.entries(expected)) {
    expect(live.bundle.evaluateRuleset(name, input).value).toEqual(value)
    expect(aot[`evalRule_${name}`]!(input)).toEqual(value)
  }
})

test.each(["browser", "v6"] as const)(
  "%s reads string lengths in conditions and required results",
  async (target) => {
    const src = `machine Lengths {
      context { prefix: string = "" }
      events { GO(q: string) EMPTY }
      ruleset measure(event: GO | EMPTY) -> number {
        | event.q.slice => -2
        | ctx.prefix.length > 0 => event.q.length
        | event.q.length == 0 => ctx.prefix.length
        _ => -1
      }
      initial idle
      state idle { on GO -> idle on EMPTY -> idle }
    }`
    const live = await loadLiveRules(src)
    assert(live.ok)
    const { bundle } = live
    const aot = target === "browser" ? undefined : await compileFixture<RuleModule>(src, "rules")
    function measure(prefix: string, event: Record<string, unknown>) {
      const input = { context: { prefix }, event }
      return aot ? aot.evalRule_measure!(input) : bundle.evaluateRuleset("measure", input).value
    }
    expect(measure("x", { type: "GO", q: "abc" })).toBe(3)
    expect(measure("", { type: "GO", q: "" })).toBe(0)
    expect(measure("", { type: "EMPTY" })).toBe(-1)
    expect(() => measure("x", { type: "EMPTY" })).toThrow(
      "Missing required value: measure#1 event.q.length",
    )
  },
)

const source = `machine Probe {
  context { threshold: number = 70 }
  events { CHECK(score: number) }
  facts(event: CHECK) { active = event.score >= ctx.threshold }
  ruleset partial(event: CHECK) strategy first -> string { | facts.active => "yes" }
  ruleset choice(event: CHECK) strategy first -> string {
    | facts.active => "first"
    | event.score >= 70 => "second"
    _ => "none"
  }
  ruleset tags(event: CHECK) strategy collect -> string[] {
    | facts.active => "a"
    | event.score >= 70 => "b"
    | facts.active => "a"
  }
  ruleset total(event: CHECK) strategy sum -> number {
    | facts.active => 25
    | event.score >= 70 => 15
  }
  ruleset explicitZero(event: CHECK) strategy sum -> number {
    | facts.active => 25
    _ => 0
  }
  ruleset peak(event: CHECK) strategy max -> number {
    | facts.active => -8
    | event.score >= 70 => -3
  }
  initial idle
  state idle { on CHECK -> idle }
}`

// Only the interpreter reports machine, source lines and execution step counts.
function comparable({ ruleset, strategy, value, facts, matchedArms }: LiveRuleEvaluation) {
  return {
    ruleset,
    strategy,
    value,
    facts,
    matchedArms: matchedArms.map(({ armIndex, ruleId, wildcard, bindings, result }) => ({
      armIndex,
      ruleId,
      wildcard,
      bindings,
      result,
    })),
  }
}

test("ADR 0004 results and fallback traces agree with live rules", async () => {
  const aot = await compileFixture<RuleModule>(source, "rules")
  const live = await loadLiveRules(source)
  assert(live.ok)
  const check = (
    score: number,
    ruleset: string,
    strategy: string,
    value: unknown,
    results: unknown[],
    fallback?: number,
  ) => {
    const input = { context: { threshold: 70 }, event: { type: "CHECK", score } }
    const expected = {
      ruleset,
      strategy,
      value,
      facts: { active: score >= 70 },
      matchedArms: results.map((result, i) => ({
        armIndex: fallback ?? i,
        ruleId: `${ruleset}#${fallback ?? i}`,
        wildcard: fallback !== undefined,
        bindings: {},
        result,
      })),
    }
    const generated = aot[`evalRule_${ruleset}WithTrace`]!(input)
    const interpreted = comparable(live.bundle.evaluateRuleset(ruleset, input))
    expect(generated).toEqual(expected)
    expect(interpreted).toEqual(expected)
  }
  check(70, "choice", "first", "first", ["first"])
  check(69, "choice", "first", "none", ["none"], 2)
  check(70, "tags", "collect", ["a", "b", "a"], ["a", "b", "a"])
  check(69, "tags", "collect", [], [])
  check(70, "total", "sum", 40, [25, 15])
  check(69, "total", "sum", 0, [])
  check(70, "explicitZero", "sum", 25, [25])
  check(69, "explicitZero", "sum", 0, [0], 1)
  check(70, "peak", "max", -3, [-8, -3])
  check(69, "peak", "max", 0, [])
  const input = { context: { threshold: 70 }, event: { type: "CHECK", score: 69 } }
  const failure = { failure: "non-exhaustive", type: "Error" }
  expect(outcome(() => aot.evalRule_partialWithTrace!(input))).toStrictEqual(failure)
  expect(outcome(() => live.bundle.evaluateRuleset("partial", input))).toStrictEqual(failure)
})

// Compare the shared runtime failure, without equating unrelated exceptions
// or interpreter-only limits to a missing first-strategy fallback.
function outcome(run: () => unknown) {
  try {
    return run()
  } catch (error) {
    if (error instanceof Error && error.message === "Non-exhaustive ruleset: partial") {
      return { failure: "non-exhaustive", type: error.name }
    }
    throw error
  }
}

const trials = process.env.SC_EXTENDED === "1" ? 1024 : 16

function generator(seed: number) {
  let state = seed
  return <T>(...choices: T[]) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return choices[Math.floor((state / 2 ** 32) * choices.length)]!
  }
}

async function sample(name: "emotion-intake" | "risk-order") {
  const text = readFileSync(
    join(import.meta.dirname, "../../../examples/models/basics", name + ".sc"),
    "utf8",
  )
  const aot = await compileFixture<RuleModule>(text, "rules")
  const live = await loadLiveRules(text)
  assert(live.ok)
  return (input: LiveEvalInput, ruleset: string, seed: number, expected?: unknown) => {
    const replay = JSON.stringify({ name, seed, ruleset, input })
    try {
      const generated = aot[`evalRule_${ruleset}WithTrace`]!(structuredClone(input))
      const interpreted = comparable(live.bundle.evaluateRuleset(ruleset, input))
      expect(generated, replay).toStrictEqual(interpreted)
      if (expected !== undefined) {
        expect(generated, replay).toStrictEqual(expected)
        expect(interpreted, replay).toStrictEqual(expected)
      }
    } catch (cause) {
      throw new Error(replay, { cause })
    }
  }
}

function arm(ruleset: string, armIndex: number, result: unknown, bindings = {}, wildcard = false) {
  return { armIndex, ruleId: `${ruleset}#${armIndex}`, wildcard, bindings, result }
}

test("emotion-intake.sc facts, ordered matches and tone override", async () => {
  const compare = await sample("emotion-intake")
  const stimulus = (
    kind: string,
    intensity: number,
    trust: number,
    fatigue: number,
    severity: number,
  ) => ({
    context: { trust, fatigue, tone: { _adt: "StimulusTone", _tag: "Harsh", severity } },
    event: { type: "STIMULUS", kind, intensity },
  })
  const intense = stimulus("insult", 70, 29, 65, 85)
  const facts = {
    escalated: true,
    isHostile: true,
    isIntense: true,
    isLowTrust: true,
    isFatigued: true,
    isPositive: false,
  }
  const tags = ["hostile", "intense", "escalated", "low_trust", "fatigued"]
  const seed = 1101
  compare(intense, "tags", seed, {
    ruleset: "tags",
    strategy: "collect",
    facts,
    value: tags,
    matchedArms: tags.map((tag, i) => arm("tags", i, tag)),
  })
  compare(intense, "arousalDelta", seed, {
    ruleset: "arousalDelta",
    strategy: "sum",
    facts,
    value: 70,
    matchedArms: [
      ...[25, 15, 10, 8].map((n, i) => arm("arousalDelta", i, n)),
      arm("arousalDelta", 4, 12, { sev: 85 }),
    ],
  })
  compare(intense, "peakIntensity", seed, {
    ruleset: "peakIntensity",
    strategy: "max",
    facts,
    value: 85,
    matchedArms: [arm("peakIntensity", 0, 85), arm("peakIntensity", 1, 70)],
  })
  const value = { _adt: "EmotionTrigger", _tag: "Hostility", reason: "harsh_tone_override" }
  compare(intense, "evaluateTrigger", seed, {
    ruleset: "evaluateTrigger",
    strategy: "first",
    facts,
    value,
    matchedArms: [arm("evaluateTrigger", 0, value, { sev: 85 })],
  })
  const pick = generator(seed)
  for (let i = 0; i < trials; i++) {
    const input = stimulus(
      pick("insult", "threat", "praise", "apology", "other"),
      pick(69, 70, 71, 90),
      pick(29, 30, 31),
      pick(64, 65, 66),
      pick(69, 70, 84, 85, 86),
    )
    for (const rule of ["tags", "arousalDelta", "peakIntensity", "evaluateTrigger"])
      compare(input, rule, seed)
  }
})

test("risk-order.sc ADT, strict score threshold and fallback", async () => {
  const compare = await sample("risk-order")
  const order = (risk: unknown, amount: number, isVip = false, blacklisted = false) => ({
    context: { risk, isVip, blacklisted },
    event: { type: "SUBMIT", money: { amount, currency: "CNY" } },
  })
  const high = (score: number) => ({ _adt: "RiskLevel", _tag: "High", score })
  const medium = { _adt: "RiskLevel", _tag: "Medium", reason: "audit" }
  const seed = 1102
  const ruleset = "evaluateOrder"
  for (const [input, index, value, bindings] of [
    [
      order("bypass", 10000, false, true),
      0,
      { _adt: "Decision", _tag: "Reject", reason: "blacklisted" },
      {},
    ],
    [order("bypass", 10000), 1, { _adt: "Decision", _tag: "Approve" }, {}],
    [order(high(80), 9999), 6, { _adt: "Decision", _tag: "Approve" }, {}],
    [order(high(80), 10000), 5, { _adt: "Decision", _tag: "Review", reason: "high_amount" }, {}],
    [order(high(80), 10000, true), 6, { _adt: "Decision", _tag: "Approve" }, {}],
    [
      order(high(81), 10000),
      3,
      { _adt: "Decision", _tag: "Reject", reason: "high_risk" },
      { score: 81 },
    ],
    [
      order(medium, 10000),
      4,
      { _adt: "Decision", _tag: "Review", reason: "audit" },
      { reason: "audit" },
    ],
  ] as const) {
    compare(input, ruleset, seed, {
      ruleset,
      strategy: "first",
      facts: {},
      value,
      matchedArms: [arm(ruleset, index, value, bindings, index === 6)],
    })
  }
  const pick = generator(seed)
  for (let i = 0; i < trials; i++) {
    const risk = pick<unknown>(high(pick(79, 80, 81)), medium, "bypass", null, { manualFlag: true })
    compare(
      order(risk, pick(9999, 10000, 10001), pick(true, false), pick(true, false)),
      ruleset,
      seed,
    )
  }
})

test("event fields shared across different payloads", async () => {
  const src = `machine Payload {
    events { A(n: number) B }
    facts(event: A | B) { large = event.n >= 10 }
    ruleset guarded(event: A | B) -> number { | event.type == "A" => event.n _ => 0 }
    ruleset conditional(event: A | B) -> number { | facts.large => event.n _ => 0 }
    initial idle
    state idle { on A -> idle on B -> idle }
  }`
  const live = await loadLiveRules(src)
  assert(live.ok)
  const aot = await compileFixture<RuleModule>(src, "rules")
  for (const event of [{ type: "A", n: 12 }, { type: "B" }]) {
    const input = { context: {}, event }
    for (const rule of ["guarded", "conditional"]) {
      const expected = comparable(live.bundle.evaluateRuleset(rule, input))
      expect(aot[`evalRule_${rule}WithTrace`]!(input)).toEqual(expected)
    }
  }
})

const payloadRules = `type Maybe = number | undefined
type OptionalCount = Maybe
type Counts = OptionalCount[]
type CountList = (Counts)
newtype Count = number
newtype MaybeCount = OptionalCount
data Report { Full(n: number) Empty(n: OptionalCount) Wrapped(n: Count) }
machine PayloadRules {
  events { A(n: number, counts: CountList, info: { inner?: { size: number } }) B }
  facts(event: A | B) { copied = event.n large = event.info.inner.size >= 10 }
  ruleset wholeEvent(event: A | B) -> unknown { _ => event }
  ruleset wholeContext -> unknown { _ => ctx }
  ruleset raw(event: A | B) -> number { _ => event.n }
  ruleset indirect(event: A | B) -> number { _ => facts.copied }
  ruleset nested(event: A | B) -> number { _ => event.info.inner.size }
  ruleset optional(event: A | B) -> number | undefined { _ => event.n }
  ruleset alias(event: A | B) -> OptionalCount { _ => facts.copied }
  ruleset full(event: A | B) -> Report { _ => Report.Full(event.n) }
  ruleset empty(event: A | B) -> Report { _ => Report.Empty(event.n) }
  ruleset wrapped(event: A | B) -> Report { _ => Report.Wrapped(Count(event.n)) }
  ruleset maybeWrapped(event: A | B) -> MaybeCount { _ => MaybeCount(event.n) }
  ruleset total(event: A | B) strategy sum -> number { | event.type == "B" => event.n }
  ruleset peak(event: A | B) strategy max -> number { | facts.large => 1 _ => event.n }
  ruleset list(event: A | B) strategy collect -> number[] { _ => event.n }
  ruleset optionalList(event: A | B) strategy collect -> OptionalCount[] { _ => event.n }
  ruleset grouped(event: A | B) strategy collect -> (OptionalCount[]) { _ => event.n }
  ruleset aliased(event: A | B) strategy collect -> CountList { _ => event.n }
  ruleset matrix(event: A | B) strategy collect -> CountList[] { _ => event.counts }
  ruleset safe(event: A | B) -> number { | facts.large => event.info.inner.size _ => 0 }
  initial idle
  state idle { on A -> idle on B -> idle }
}`

test.each(["browser", "v6"] as const)(
  "%s checks required values only on a selected arm",
  async (target) => {
    const live = await loadLiveRules(payloadRules)
    assert(live.ok)
    const aot =
      target === "browser" ? undefined : await compileFixture<RuleModule>(payloadRules, "rules")
    const { bundle } = live
    function run(name: string, event: Record<string, unknown>) {
      const input = { context: {}, event }
      return aot
        ? aot[`evalRule_${name}WithTrace`]!(input)
        : comparable(bundle.evaluateRuleset(name, input))
    }
    for (const invalid of [{ type: "A" }, { type: "A", n: undefined, info: {} }]) {
      for (const name of ["raw", "optional", "safe", "total"])
        expect(() => run(name, invalid)).toThrow(
          expect.objectContaining({ name: "RuleInputError", rule: name, path: "event.n" }),
        )
    }
    {
      const event = { type: "B" }
      for (const rule of ["raw", "indirect", "full", "wrapped", "peak", "list", "total"]) {
        const id = rule === "peak" ? 1 : 0
        const path = rule === "indirect" ? "facts.copied" : "event.n"
        expect(() => run(rule, event)).toThrow(
          new TypeError(`Missing required value: ${rule}#${id} ${path}`),
        )
      }
      expect(() => run("nested", event)).toThrow(
        new TypeError("Missing required value: nested#0 event.info.inner.size"),
      )
      expect(() => run("matrix", event)).toThrow(
        new TypeError("Missing required value: matrix#0 event.counts"),
      )
      for (const [rule, value] of [
        ["safe", 0],
        ["optional", undefined],
        ["alias", undefined],
        ["optionalList", [undefined]],
        ["grouped", [undefined]],
        ["aliased", [undefined]],
        ["empty", { _adt: "Report", _tag: "Empty", n: undefined }],
        ["maybeWrapped", { _tag: "MaybeCount", value: undefined }],
      ] as const)
        expect(run(rule, event)).toMatchObject({ value })
    }
    const a = { type: "A", n: 0, counts: [undefined, 1], info: { inner: { size: 11 } } }
    expect(run("wholeEvent", a)).toMatchObject({ value: a })
    expect(run("wholeContext", a)).toMatchObject({ value: {} })
    expect(run("matrix", a)).toMatchObject({ value: [[undefined, 1]] })
    expect(run("safe", a)).toMatchObject({ value: 11 })
    expect(run("raw", a)).toMatchObject({ value: 0 })
    expect(run("total", a)).toMatchObject({ value: 0, matchedArms: [] })
    expect(run("peak", a)).toMatchObject({ value: 1 })
  },
)

test("v6 diagnoses rule names that would overwrite another trace function", async () => {
  const text = `machine Probe {
    ruleset check -> number { _ => 1 }
    ruleset checkWithTrace -> number { _ => 2 }
    initial idle
    final idle
  }`
  await expect(compileFixture(text)).rejects.toThrow(
    /:3: .*conflicting rule export evalRule_checkWithTrace/,
  )
})

test.each(["browser", "v6"] as const)(
  "%s distinguishes nominal tags, named primitive guards and own constructor fields",
  async (target) => {
    const src = `newtype Ticket = string
      data Status { Ticket }
      data Envelope { Wrap(x: Ticket | Status) Raw(prototype: string | number, constructor: string) }
      machine Receive {
        events { GO(packet: Envelope) }
        ruleset classify(event: GO) -> string {
          event.packet is Envelope.Wrap(Ticket(_)) => "newtype"
          | event.packet is Envelope.Wrap(Status.Ticket()) => "data"
          | event.packet is Envelope.Raw(prototype: string) => "text"
          | event.packet is Envelope.Raw(_, _) => "number"
          _ => "none"
        }
        initial idle
        state idle { on GO -> idle }
      }`
    const live = await loadLiveRules(src)
    assert(live.ok)
    const aot = target === "browser" ? undefined : await compileFixture<RuleModule>(src, "rules")
    const { bundle } = live
    function classify(fields: Record<string, unknown>) {
      const input = { context: {}, event: { type: "GO", packet: { _adt: "Envelope", ...fields } } }
      return aot ? aot.evalRule_classify!(input) : bundle.evaluateRuleset("classify", input).value
    }
    expect.soft(classify({ _tag: "Wrap", x: { _adt: "Status", _tag: "Ticket" } })).toBe("data")
    expect.soft(classify({ _tag: "Wrap", x: { _tag: "Ticket", value: "a" } })).toBe("newtype")
    expect.soft(classify({ _tag: "Raw", prototype: "a", constructor: "b" })).toBe("text")
    expect.soft(classify({ _tag: "Raw", prototype: 123, constructor: "b" })).toBe("number")
    expect(() => classify({ _tag: "Raw", prototype: 123 })).toThrow(/event.packet.constructor/)
  },
)

test.each(["browser", "v6"] as const)(
  "%s requires own fields for nested records and explicit constructor arguments",
  async (target) => {
    const src = `newtype Id = string
      data Packet { Wrap(row: { prototype: string, note?: string }) Key(id: Id) Raw(row: { __proto__: string }) }
      machine M {
        events { GO(packet: Packet) }
        ruleset read(event: GO) -> string {
          event.packet is Packet.Wrap({prototype: "a", note: _}) => "note"
          | event.packet is Packet.Wrap({prototype: "a"}) => "yes"
          | event.packet is Packet.Key(id: Id(_)) => "key"
          | event.packet is Packet.Raw({__proto__}) => __proto__
          _ => "no"
        }
        initial A
        state A { on GO -> A }
      }`
    const live = await loadLiveRules(src)
    assert(live.ok, JSON.stringify(live))
    const aot = target === "browser" ? undefined : await compileFixture<RuleModule>(src, "rules")
    const { bundle } = live
    function read(packet: unknown) {
      const input = { context: {}, event: { type: "GO", packet } }
      return aot ? aot.evalRule_readWithTrace!(input) : bundle.evaluateRuleset("read", input)
    }
    function wrap(row: unknown) {
      return read({ _adt: "Packet", _tag: "Wrap", row })
    }
    expect.soft(wrap({ prototype: "a" })).toMatchObject({ value: "yes" })
    expect.soft(wrap({ prototype: "a", note: "" })).toMatchObject({ value: "note" })
    expect(() => wrap(Object.create({ prototype: "a" }))).toThrow(/event.packet.row.prototype/)
    expect.soft(wrap({ __proto__: { note: "x" }, prototype: "a" })).toMatchObject({ value: "yes" })
    const key = { _adt: "Packet", _tag: "Key" }
    const id = { _tag: "Id", value: "x" }
    expect.soft(read({ ...key, id })).toMatchObject({ value: "key" })
    expect(() => read({ ...key, __proto__: { id } })).toThrow(/event.packet.id/)
    expect(() => read({ ...key, id: { _tag: "Id", __proto__: { value: "x" } } })).toThrow(
      /event.packet.id.value/,
    )
    const row = { ["__proto__"]: "safe" }
    expect(read({ _adt: "Packet", _tag: "Raw", row })).toMatchObject({
      value: "safe",
      matchedArms: [{ bindings: row }],
    })
  },
)

const discount = "Option<number | null | undefined>"
const quote = `Result<${discount}, PaymentDeclined>`

test.each([`-> ${quote}`, `-> ${discount} fails PaymentDeclined`])(
  "discount lookup %s preserves nested bindings in live rules, v6 traces and actions",
  async (signature) => {
    const src = `
      error PaymentDeclined(reason: string)
      machine Order {
        context { quote: ${quote} = Result.Ok(Option.None) selected: string = "" }
        events { SET(quote: ${quote}) CHECK(sample:boolean) BLOCK(reason: string) }
        actions { record(text: string) }
        facts(event: CHECK | BLOCK) { blocked = event.type == "BLOCK" sampled = event.type == "CHECK" and event.sample }
        ruleset lookup(event: CHECK | BLOCK) ${signature} {
          | facts.blocked => Result.Err(PaymentDeclined(event.reason))
          | ctx.quote is Result.Err(PaymentDeclined(reason)) => Result.Err(PaymentDeclined(reason))
          | ctx.quote is Result.Ok(Option.Some(rate)) => Result.Ok(Option.Some(rate))
          _ => Result.Ok(Option.None)
        }
        initial Idle
        state Idle {
          on SET -> Idle assign { quote = event.quote }
          on CHECK -> match lookup(event) {
            | Result.Err(PaymentDeclined(reason)) => Denied assign { selected = reason } / record(reason)
            | Result.Ok(Option.Some(rate)) => Applied assign { selected = "some" } / record("some")
            | Result.Ok(Option.None) => FullPrice assign { selected = "none" } / record("none")
          }
        }
        final Denied
        final Applied
        final FullPrice
      }`
    const live = await loadLiveRules(src)
    assert(live.ok, JSON.stringify(live.diagnostics))
    const { implementOrder, rulesOrder } = await compileFixture<{
      implementOrder(this: void, impl: object): AnyStateMachine
      rulesOrder: { evalRule_lookupWithTrace(input: LiveEvalInput): unknown }
    }>(src)
    const denied = (reason: string) => ({
      _adt: "Result",
      _tag: "Err",
      error: { _tag: "PaymentDeclined", reason },
    })
    const some = (value: number | null | undefined) => ({
      _adt: "Result",
      _tag: "Ok",
      value: { _adt: "Option", _tag: "Some", value },
    })
    const none = { _adt: "Result", _tag: "Ok", value: { _adt: "Option", _tag: "None" } }
    const seed = 4601
    const pick = generator(seed)
    const cases = [
      { value: none, index: 3, bindings: {}, target: "FullPrice", selected: "none" },
      ...[0, null, undefined].map((rate) => ({
        value: some(rate),
        index: 2,
        bindings: { rate },
        target: "Applied",
        selected: "some",
      })),
      {
        value: denied("limit"),
        index: 1,
        bindings: { reason: "limit" },
        target: "Denied",
        selected: "limit",
      },
    ]
    const calls = vi.fn(() => true)
    for (const { value, target, selected } of cases) {
      calls.mockClear()
      const record = vi.fn()
      const actor = createActor(implementOrder({ actions: { record } })).start()
      try {
        actor.send({ type: "SET", quote: value })
        expect(calls).not.toHaveBeenCalled()
        actor.send({
          type: "CHECK",
          get sample() {
            return calls()
          },
        })
        expect(calls).toHaveBeenCalledTimes(1)
        expect(record.mock.calls).toStrictEqual([
          [
            selected,
            { context: { quote: value, selected: "" }, event: { type: "CHECK", sample: true } },
          ],
        ])
        expect(actor.getSnapshot()).toMatchObject({ value: target, context: { selected } })
      } finally {
        actor.stop()
      }
    }
    const runs = [
      (input: LiveEvalInput) => comparable(live.bundle.evaluateRuleset("lookup", input)),
      (input: LiveEvalInput) => rulesOrder.evalRule_lookupWithTrace(input),
    ]
    for (let i = 0; i < cases.length + trials; i++) {
      const { value, index, bindings } = cases[i] ?? pick(...cases)
      const blocked = i >= cases.length && pick(true, false)
      const reason = pick("", "invalid", "expired")
      const event = blocked ? { type: "BLOCK", reason } : { type: "CHECK", sample: true }
      const input = { context: { quote: value, selected: "" }, event }
      const result = blocked ? denied(reason) : value
      const expected = {
        ruleset: "lookup",
        strategy: "first",
        facts: { blocked, sampled: !blocked },
        value: result,
        matchedArms: [
          arm(
            "lookup",
            blocked ? 0 : index,
            result,
            blocked ? {} : bindings,
            !blocked && index === 3,
          ),
        ],
      }
      for (const run of runs)
        expect(run(structuredClone(input)), `seed=${seed} trial=${i}`).toStrictEqual(expected)
    }
    for (const run of runs)
      expect(() =>
        run({ context: { quote: none, selected: "" }, event: { type: "BLOCK" } }),
      ).toThrow(
        expect.objectContaining({ name: "RuleInputError", rule: "lookup", path: "event.reason" }),
      )
  },
)
