import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, type LiveEvalInput } from "../src/browser.js"
import { compileModuleIR, createStatechartServices, type Model } from "../src/index.js"
import { compileFixture } from "./compile-fixture.js"
import { compileDualFixture } from "./dual-fixture.js"
import {
  divideInput,
  division,
  outputs,
  overflowError,
  overflowInput,
  quote,
  quoteInput,
  totals,
} from "./numeric-source.js"

type Rules = Record<string, (input: LiveEvalInput) => unknown>

test("v6 stops a sum on the overflowing contribution before reading another result", async () => {
  const rules = await compileFixture<Rules>(totals, "rules")
  const context = {
    n: 1e308,
    get later() {
      throw new Error("late contribution")
    },
  }
  for (const key of ["evalRule_total", "evalRule_totalWithTrace"]) {
    expect(() => rules[key]!({ context, event: {} })).toThrow(new RangeError(overflowError))
  }
})

test("v6 checks numeric results and normalizes signed zero in traces", async () => {
  const rules = await compileFixture<Rules>(outputs, "rules")
  for (const name of ["total", "peak", "direct", "list"]) {
    const run = (n: unknown) =>
      rules["evalRule_" + name + "WithTrace"]!({ context: { n }, event: {} })
    for (const n of [NaN, -Infinity, Infinity]) {
      expect(() => run(n)).toThrow(`(${name}#${name === "peak" ? 1 : 0})`)
    }
    if (name === "total" || name === "peak") {
      for (const n of [
        "1",
        null,
        true,
        {
          valueOf() {
            throw new Error("coercion")
          },
        },
      ])
        expect(() => run(n)).toThrow(RangeError)
    }
    expect(run(-0)).toMatchObject({
      value: name === "list" ? [0] : 0,
      matchedArms: [{ result: 0 }],
    })
  }
})

test("facts keep declaration locations and grouped matches can shadow ctx", async () => {
  const source = `machine Shadow {
    context { n: number = 40 rate: Option<number> = Option.None }
    facts { copied = (ctx.n) }
    ruleset choose -> number {
      ((ctx.rate is Option.Some(ctx) where ctx / 2 > 0)) => ctx * 3
      _ => facts.copied
    }
  }`
  const rules = await compileFixture<Rules>(source, "rules")
  const run = (n: number) =>
    rules.evalRule_chooseWithTrace!({
      context: { n, rate: { _adt: "Option", _tag: "Some", value: 7 } },
      event: {},
    })
  expect(run(-0)).toMatchObject({
    facts: { copied: 0 },
    value: 21,
    matchedArms: [{ bindings: { ctx: 7 } }],
  })
  expect(() => run(NaN)).toThrow(
    new RangeError(`Expected a finite number at line 3, offset ${source.indexOf("copied =")}`),
  )
})

test("a local shadow of facts or Option never inherits a snapshot's scalar proof", async () => {
  const source = `machine Shadow {
    events { GO(item: Option<{ n: number, None: number }>) }
    facts { n = 1 }
    ruleset local -> number { event.item is Option.Some(facts) => facts.n _ => 0 }
    ruleset other -> number { event.item is Option.Some(Option) => Option.None _ => 0 }
  }`
  const rules = await compileFixture<Rules>(source, "rules")
  for (const name of ["local", "other"]) {
    const value = { n: Infinity, None: Infinity }
    const event = { type: "GO", item: { _adt: "Option", _tag: "Some", value } }
    expect(() => rules["evalRule_" + name]!({ context: {}, event })).toThrow(`(${name}#0)`)
  }
})

test("IR retains arithmetic grouping, spans and bindings and canonicalizes negative zero", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const source = quote + "\n" + outputs
  const doc = await parse(source, { validation: true })
  const ir = compileModuleIR(doc.parseResult.value)
  const [price, out] = ir.machines
  expect(out!.rulesets.find((r) => r.name === "literal")!.arms[0]!.result).toStrictEqual({
    kind: "literal",
    value: 0,
  })
  expect(price!.rulesets[0]!.arms[0]!.condition).toMatchObject({
    kind: "is",
    pattern: { args: [{ pattern: { kind: "binding", name: "x" } }] },
  })
  const total = price!.facts.find((f) => f.name === "total")!.expr
  assert(total.kind === "value" && total.subject.kind === "arithmetic")
  const { start, end } = total.subject.source
  expect(source.slice(start, end)).toBe("-(facts.base + 1.5) * 2 / 4")
  expect(total.subject).toMatchObject({
    op: "/",
    left: { op: "*", left: { kind: "negated", operand: { op: "+" } } },
  })
  expect(ir).toStrictEqual(JSON.parse(JSON.stringify(ir)))
})

test("v6 checks operands in order and catches intermediate overflow", async () => {
  const source = `machine Strict {
    context { a: number = 0 b: number = 0 }
    ruleset read -> number { _ => ctx.a + (1 / ctx.b) }
    ruleset huge -> number { _ => ctx.a * 2 / 2 }
  }`
  const rules = await compileFixture<Rules>(source, "rules")
  const order: string[] = []
  const read = (value: unknown) =>
    rules.evalRule_read!({
      context: {
        get a() {
          order.push("a")
          return value
        },
        get b() {
          order.push("b")
          return 2
        },
      },
      event: {},
    })
  expect(read(2)).toBe(2.5)
  expect(order).toEqual(["a", "b"])
  for (const invalid of [undefined, null, "2", NaN, Infinity, 1n]) {
    order.length = 0
    expect(() => read(invalid)).toThrow(
      new RangeError(
        `Expected a finite number at line 3, offset ${source.indexOf("ctx.a +")} (read#0)`,
      ),
    )
    expect(order).toEqual(["a"])
  }
  expect(() => rules.evalRule_huge!({ context: { a: 1e308 }, event: {} })).toThrow(RangeError)
})

test("compiled Pure and Effect rules share live traces and located arithmetic failures", async ({
  onTestFinished,
}) => {
  const decimals = `machine Decimals {
    events { GO(d: 0.25 | 0.5) }
    facts { half = 0.5 other = -0.5 copy = facts.half }
    ruleset amount -> 0.5 { _ => (facts.half) }
    ruleset nested -> Option<0.5> { _ => Option.Some((facts.copy)) }
    ruleset cost -> number {
      facts.half == facts.other => 0
      | event.d != 0 and facts.half != 0 => 1 / event.d
      _ => 0
    }
  }`
  const source = [totals, quote, division, decimals].join("\n")
  const dest = await compileDualFixture(source, onTestFinished)
  const load = (entry: string) =>
    createRequire(import.meta.url)(join(dest, "src", entry + ".js")) as Record<string, Rules>
  const shared = load("rules")
  const live = await loadLiveRules(quote)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const expected = live.bundle.evaluateAll(quoteInput)
  for (const entry of ["index", "effect"]) {
    const compiled = load(entry)
    for (const name of ["rulesLedger", "rulesQuote", "rulesDivide", "rulesDecimals"]) {
      expect(compiled[name]).toBe(shared[name])
    }
    const params = { context: {}, event: { type: "GO", d: 0.25 } }
    expect(compiled.rulesDecimals!.evalRule_amount!(params)).toBe(0.5)
    expect(compiled.rulesDecimals!.evalRule_nested!(params)).toMatchObject({ value: 0.5 })
    expect(compiled.rulesDecimals!.evalRule_cost!(params)).toBe(4)
    for (const { ruleset, strategy, facts, value, matchedArms } of Object.values(expected)) {
      const run = compiled.rulesQuote![`evalRule_${ruleset}WithTrace`]!
      expect(run(quoteInput)).toStrictEqual({
        ruleset,
        strategy,
        facts,
        value,
        matchedArms: matchedArms.map(({ armIndex, ruleId, wildcard, bindings, result }) => ({
          armIndex,
          ruleId,
          wildcard,
          bindings,
          result,
        })),
      })
    }
    expect(() => compiled.rulesLedger!.evalRule_totalWithTrace!(overflowInput)).toThrow(
      new RangeError(overflowError),
    )
    for (const [name, operation] of [
      ["condition", "event.n / event.d"],
      ["filtered", "x / event.d"],
      ["nested", "2 / event.d"],
    ] as const) {
      const offset = source.indexOf(operation)
      const line = source.slice(0, offset).split("\n").length
      expect(() => compiled.rulesDivide!["evalRule_" + name]!(divideInput)).toThrow(
        new RangeError(`Division by zero at line ${line}, offset ${offset} (${name}#0)`),
      )
    }
  }
}, 40000)

test("live, Pure and Effect check dynamic scalars even on paths declared nonnumeric", async ({
  onTestFinished,
}) => {
  const lookup = readFileSync(
    join(import.meta.dirname, "../../../examples/models/effect-checkout/lookup.sc"),
    "utf8",
  )
  const dynamic = `type Amount = number | string
    machine Dynamic {
      events { GO(raw: unknown, amount: Amount, loose: any, note: string) }
      facts { copied = event.raw }
      ruleset copy -> unknown { _ => facts.copied }
      ruleset alias -> Amount { _ => event.amount }
      ruleset packed -> Option<any> { _ => Option.Some(event.loose) }
      ruleset capture -> boolean { event is { note } => true _ => false }
    }`
  async function check(source: string, cases: Record<string, [field: string, marker: string]>) {
    const live = await loadLiveRules(source)
    assert(live.ok, JSON.stringify(live.diagnostics))
    const { bundle } = live
    const dest = await compileDualFixture(source, onTestFinished)
    const load = createRequire(import.meta.url)
    const targets = ["index", "effect"].map(
      (entry) => load(join(dest, "src", entry + ".js"))["rules" + bundle.machineName] as Rules,
    )
    for (const [name, [field, marker]] of Object.entries(cases)) {
      const offset = source.indexOf(marker)
      const line = source.slice(0, offset).split("\n").length
      const ruleId = name + "#0"
      const where = `line ${line}, offset ${offset}` + (name === "copy" ? "" : ` (${ruleId})`)
      for (const run of [
        (input: LiveEvalInput) => bundle.evaluateRuleset(name, input),
        ...targets.map((rules) => rules[`evalRule_${name}WithTrace`]!),
      ]) {
        for (const n of [NaN, Infinity, -Infinity, -0, 2.5]) {
          let reads = 0
          const host = {
            type: "GO",
            get [field]() {
              reads++
              return n
            },
          }
          const input =
            name === "lookup" ? { context: host, event: {} } : { context: {}, event: host }
          if (!Number.isFinite(n)) {
            expect(() => run(input)).toThrow(new RangeError("Expected a finite number at " + where))
          } else {
            const scalar = n === 0 ? 0 : n
            const value = name === "packed" ? { value: scalar } : name === "capture" ? true : scalar
            expect(run(input)).toMatchObject({
              value,
              facts: name === "copy" ? { copied: scalar } : {},
              matchedArms: [
                { ruleId, result: value, bindings: name === "capture" ? { note: scalar } : {} },
              ],
            })
          }
          expect(reads).toBe(1)
        }
      }
    }
  }
  await check(lookup, { lookup: ["result", "| _ => ctx.result"] })
  await check(dynamic, {
    copy: ["raw", "copied ="],
    alias: ["amount", "_ => event.amount"],
    packed: ["loose", "_ => Option.Some"],
    capture: ["note", "event is { note }"],
  })
}, 40000)

test("constructed values and recorded scalar bindings cannot publish invalid numbers", async () => {
  const source = `machine M {
    context { n: number = 0 packet: Option<number> = Option.None }
    ruleset wrapped -> Option<Option<number>> { _ => Option.Some(Option.Some((ctx.n))) }
    ruleset capture -> number { ctx.packet is Option.Some(x) => 1 _ => 0 }
    ruleset guard -> number { Option.Some(ctx.n) is Option.Some(_) => 1 _ => 0 }
  }`
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const aot = await compileFixture<Rules>(source, "rules")
  for (const name of ["wrapped", "capture", "guard"]) {
    for (const n of [Infinity, NaN, -0]) {
      const params = {
        context: { n, packet: { _adt: "Option", _tag: "Some", value: n } },
        event: {},
      }
      for (const run of [
        () => live.bundle.evaluateRuleset(name, params),
        () => aot["evalRule_" + name + "WithTrace"]!(params),
      ]) {
        if (n !== 0) expect(run).toThrow("(" + name + "#0)")
        else if (name === "wrapped") expect(run()).toMatchObject({ value: { value: { value: 0 } } })
        else if (name === "capture")
          expect(run()).toMatchObject({ matchedArms: [{ bindings: { x: 0 } }] })
      }
    }
  }
})

test("a grouped event binding shadows the outer trigger in its where and result", async () => {
  const source = `machine M {
    events { GO(t: Option<{n: number}>) }
    ruleset r -> number { ((event.t is Option.Some(event) where event.n / 2 > 0)) => event.n + 1 _ => 0 }
  }`
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const aot = await compileFixture<Rules>(source, "rules")
  const params = {
    context: {},
    event: { type: "GO", t: { _adt: "Option", _tag: "Some", value: { n: 6 } } },
  }
  expect(live.bundle.evaluateRuleset("r", params).value).toBe(7)
  expect(aot.evalRule_r!(params)).toBe(7)
})
