import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, type LiveEvalInput, type LiveRuleEvaluation } from "../src/browser.js"
import { compileMachineToXState, createStatechartServices, type Model } from "../src/index.js"

const source = `machine Probe {
  context { threshold: number = 70 }
  events { CHECK(score: number) }
  facts { active = event.score >= ctx.threshold }
  ruleset choice strategy first -> string {
    | facts.active => "first"
    | event.score >= 70 => "second"
    _ => "none"
  }
  ruleset tags strategy collect -> string[] {
    | facts.active => "a"
    | event.score >= 70 => "b"
    | facts.active => "a"
  }
  ruleset total strategy sum -> number {
    | facts.active => 25
    | event.score >= 70 => 15
  }
  ruleset explicitZero strategy sum -> number {
    | facts.active => 25
    _ => 0
  }
  ruleset peak strategy max -> number {
    | facts.active => -8
    | event.score >= 70 => -3
  }
  initial idle
  state idle { on CHECK -> idle }
}`

async function compile(sourceText: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(sourceText, { validation: true })
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const model = doc.parseResult.value
  const code = compileMachineToXState(model.machines[0]!, model)
  // Load the emitted module with Node's TypeScript support beside the package's xstate dependency.
  const dir = mkdtempSync(join(import.meta.dirname, ".aot-"))
  try {
    const file = join(dir, "probe.mts")
    writeFileSync(file, code)
    return createRequire(import.meta.url)(file) as Record<string, (input: LiveEvalInput) => unknown>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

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

test("generated traces and live rules agree on ADR 0004 results and fallback arms", async () => {
  const aot = await compile(source)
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
})
