import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, toReasonerFacts, validateStatechartSource } from "../src/browser.js"

async function trace(rule: string) {
  const loaded = await loadLiveRules(
    `data Inner { Some(n:number) } data Outer { Wrap(inner:Inner) } machine M { ruleset score ${rule} }`,
  )
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  return loaded.bundle.evaluateRuleset("score", { context: {}, event: {} })
}
test.each(["sum", "max"])(
  "TASK-6.3 %s emits one result without fallback contributions",
  async (strategy) => {
    for (const fallback of ["", "_ => 0", "_ => 10"]) {
      const result = await trace(`strategy ${strategy} -> number { | false => 7 ${fallback} }`)
      expect(result.matchedArms.length).toBe(fallback ? 1 : 0)
      expect(toReasonerFacts(result)).toEqual([
        expect.objectContaining({
          predicateName: "score",
          args: ["user", fallback.endsWith("10") ? 10 : 0],
          source: { kind: "base", origin: "statechart:M.score" },
        }),
      ])
    }
  },
)
test("TASK-6.3 negative max preserves every candidate, excluding default", async () => {
  const result = await trace("strategy max -> number { | true => -20 | true => -10 _ => 10 }")
  const seeds = toReasonerFacts(result)
  expect(seeds.map((s) => s.args)).toEqual([
    ["user", -10],
    ["user", "score", "score#0", -20],
    ["user", "score", "score#1", -10],
  ])
  expect(seeds[0]?.meta.tags).toEqual(["max", "score#0", "score#1"])
  expect(seeds.slice(1).map((s) => s.predicateName)).toEqual([
    "rule_contribution",
    "rule_contribution",
  ])
})
test("TASK-6.3 collect retains duplicate values and per-arm origins", async () => {
  const result = await trace('strategy collect -> string { | true => "alert" | true => "alert" }')
  const seeds = toReasonerFacts(result)
  expect(seeds.map((s) => s.args)).toEqual([
    ["user", "alert"],
    ["user", "alert"],
  ])
  expect(seeds.map((s) => s.source.origin)).toEqual([
    "statechart:M.score#0",
    "statechart:M.score#1",
  ])
  expect(toReasonerFacts(await trace('strategy collect -> string { | false => "alert" }'))).toEqual(
    [],
  )
})
test("TASK-6.3 first flattens ADTs and rejects lossy serialization", async () => {
  const seeds = toReasonerFacts(await trace("-> Inner { _ => Inner.Some(3) }"))
  expect(seeds.map((s) => s.args)).toEqual([["user", "Some", 3]])
  expect(seeds[0]?.source.origin).toBe("statechart:M.score#0")
  for (const rule of [
    "-> string | null { _ => null }",
    "-> Outer { _ => Outer.Wrap(Inner.Some(1)) }",
  ]) {
    const value = await trace(rule)
    expect(() => toReasonerFacts(value)).toThrow(TypeError)
  }
})
test.each(["rule_contribution", "fact_test"])("TASK-6.3 reserves %s", async (name) => {
  const r = await validateStatechartSource(`machine M { ruleset ${name} -> number { _ => 1 } }`)
  expect(r.ok).toBe(false)
  expect(r.diagnostics[0]?.message).toContain(name)
})

test("derived facts cannot silently drop a nested payment error", async () => {
  const live = await loadLiveRules(`
    error PaymentDeclined(reason: string)
    machine Pay {
      context { payment: Result<string, PaymentDeclined> = Result.Ok("paid") }
      facts { receipt = ctx.payment }
      ruleset score -> number { _ => 1 }
    }`)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const evaluate = (payment: unknown) =>
    live.bundle.evaluateRuleset("score", { context: { payment }, event: {} })
  const error = { _tag: "PaymentDeclined", reason: "limit" }
  const trace = evaluate({ _adt: "Result", _tag: "Err", error })
  expect(() => toReasonerFacts(trace)).toThrow(TypeError)
  expect(trace.facts).toStrictEqual({ receipt: { _adt: "Result", _tag: "Err", error } })
  expect(toReasonerFacts(evaluate(undefined)).map((seed) => seed.predicateName)).toEqual(["score"])
  for (const invalid of [null, { _adt: "Option", _tag: "Some", value: undefined }])
    expect(() => toReasonerFacts(evaluate(invalid))).toThrow(TypeError)
  expect(() => evaluate(Infinity)).toThrow(RangeError)
  // Callers may also supply an external trace that bypassed the live evaluator.
  expect(() => toReasonerFacts({ ...trace, facts: { receipt: Infinity } })).toThrow(TypeError)
  const ok = evaluate({ _adt: "Result", _tag: "Ok", value: "paid" })
  expect(toReasonerFacts(ok)[0]).toMatchObject({
    predicateName: "fact_receipt",
    args: ["user", "Ok", "paid"],
  })
})

test("flat results export tag and scalar payloads, nested results preserve the rejected trace", async () => {
  const live = await loadLiveRules(`
    error PaymentDeclined(reason: string)
    error Timeout
    machine Pay {
      ruleset none -> Option<number> { _ => Option.None }
      ruleset some -> Option<number> { _ => Option.Some(0) }
      ruleset paid -> Result<string, Timeout> { _ => Result.Ok("") }
      ruleset denied -> PaymentDeclined { _ => PaymentDeclined("limit") }
      ruleset pay -> string fails PaymentDeclined { _ => Result.Err(PaymentDeclined("limit")) }
      ruleset expired -> Result<string, Timeout> { _ => Result.Err(Timeout()) }
      ruleset mixed strategy collect -> Result<string, Timeout> {
        | true => Result.Ok("paid")
        | true => Result.Err(Timeout())
      }
    }`)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const evaluate = (name: string) => live.bundle.evaluateRuleset(name, { context: {}, event: {} })
  for (const [name, ...args] of [
    ["none", "None"],
    ["some", "Some", 0],
    ["paid", "Ok", ""],
    ["denied", "PaymentDeclined", "limit"],
  ] as const) {
    expect(toReasonerFacts(evaluate(name)).map((s) => s.args)).toStrictEqual([["user", ...args]])
  }
  for (const name of ["pay", "expired", "mixed"]) {
    const trace = evaluate(name)
    const before = structuredClone(trace)
    expect(() => toReasonerFacts(trace)).toThrow(TypeError)
    expect(trace).toStrictEqual(before)
  }
})
