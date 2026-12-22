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
