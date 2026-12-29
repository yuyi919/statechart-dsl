import { assert, expect, test } from "vite-plus/test"
import {
  evalStatechartSource,
  loadLiveRules,
  RuleStepLimitError,
  type LiveEvalInput,
} from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

const source = `machine M {
  context { d: number = 1 }
  facts { ratio = 2 / ctx.d }
  ruleset r -> number { _ => facts.ratio }
  ruleset twice -> number { _ => facts.ratio * 2 }
}`

function changingInput() {
  let calls = 0
  return {
    context: {
      get d() {
        return ++calls === 1 ? 2 : 0
      },
    },
  }
}

test("a selected rule and its report use the same facts as the v6 trace", async () => {
  const loaded = await loadLiveRules(source)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const rules = await compileFixture<{ evalRule_rWithTrace(input: LiveEvalInput): unknown }>(
    source,
    "rules",
  )
  const single = loaded.bundle.evaluateRuleset("r", changingInput())
  const expected = { value: 1, facts: { ratio: 1 }, matchedArms: [{ ruleId: "r#0", result: 1 }] }
  expect(single).toMatchObject(expected)
  expect(rules.evalRule_rWithTrace(changingInput())).toMatchObject(expected)
  const report = await evalStatechartSource(source, changingInput(), { ruleset: "r" })
  expect(report.ok, report.error).toBe(true)
  expect(report.results).toEqual({ r: single })
  expect(report.facts).toBe(report.results.r?.facts)
})

test("evaluateAll shares one frozen fact snapshot only within a single call", async () => {
  const loaded = await loadLiveRules(source)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const input = changingInput()
  const results = loaded.bundle.evaluateAll(input).results
  expect(results).toMatchObject({ r: { value: 1 }, twice: { value: 2 } })
  expect(results.r?.facts).toBe(results.twice?.facts)
  expect(Object.isFrozen(results.r?.facts)).toBe(true)
  expect(loaded.bundle.evaluateAll(input)).toMatchObject({
    ok: false,
    error: expect.stringMatching(/Division by zero/),
  })
})

test("a report for all rules reads the divisor only once", async () => {
  const report = await evalStatechartSource(source, changingInput())
  expect(report.ok, report.error).toBe(true)
  expect(report.facts).toEqual({ ratio: 1 })
  expect(report.facts).toBe(report.results.r?.facts)
  expect(report.facts).toBe(report.results.twice?.facts)
})

test("each rule keeps its own budget including the cost of shared facts", async () => {
  const loaded = await loadLiveRules(source)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const input = { context: { d: 2 } }
  const r = loaded.bundle.evaluateRuleset("r", input)
  const twice = loaded.bundle.evaluateRuleset("twice", input)
  expect([r.steps, twice.steps]).toEqual([6, 8])
  expect(loaded.bundle.evaluateAll(input, twice.steps).results).toEqual({ r, twice })
  expect(loaded.bundle.evaluateAll(input, twice.steps - 1).ok).toBe(false)
  expect(() => loaded.bundle.evaluateRuleset("twice", input, twice.steps - 1)).toThrow(
    RuleStepLimitError,
  )
  const failed = await evalStatechartSource(source, input, { maxSteps: twice.steps - 1 })
  expect(failed.ok).toBe(false)
  expect(failed.error).toContain("maximum step budget")
  expect(failed.facts).toEqual({})
  expect(failed.results).toEqual({})
})

test("facts-only reports evaluate facts, unknown rules fail before facts", async () => {
  const onlyFacts = "machine M { context { d: number = 1 } facts { ratio = 2 / ctx.d } }"
  const loaded = await loadLiveRules(onlyFacts)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const invalid = { context: { d: 0 } }
  expect(loaded.bundle.evaluateAll(invalid)).toMatchObject({
    ok: true,
    results: {},
    facts: {},
    skipped: {},
  })
  expect(await evalStatechartSource(onlyFacts, changingInput())).toMatchObject({
    ok: true,
    facts: { ratio: 1 },
    results: {},
  })
  const options = { ruleset: "unknown" }
  expect(() => loaded.bundle.evaluateRuleset("unknown", invalid)).toThrow(
    "Unknown ruleset 'unknown'",
  )
  const missing = await evalStatechartSource(source, changingInput(), options)
  expect(missing.error).toContain("Unknown ruleset 'unknown'")
  expect((await evalStatechartSource(source, invalid, options)).error).toContain("Unknown ruleset")
  for (const failed of [
    await evalStatechartSource(onlyFacts, invalid),
    await evalStatechartSource(source, invalid, { ruleset: "r" }),
  ]) {
    expect(failed.ok).toBe(false)
    expect(failed.error).toContain("Division by zero")
    expect(failed.facts).toEqual({})
    expect(failed.results).toEqual({})
  }
})
