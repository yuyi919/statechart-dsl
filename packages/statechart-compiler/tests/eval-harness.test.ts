import { describe, expect, test } from "vite-plus/test"
import { STATECHART_EVAL_CASES } from "../evals/statechart.eval.js"
import {
  calculateSimilarity,
  extractCodeBlock,
  loadSystemPrompt,
  scoreStatechartCandidate,
} from "../evals/scoring.js"

describe("Statechart DSL descriptor, system prompt, and eval harness", () => {
  test("loadSystemPrompt loads the aligned Statechart DSL system prompt", () => {
    const prompt = loadSystemPrompt()
    expect(prompt).toContain("Statechart DSL")
    expect(prompt).toContain("strategy sum")
    expect(prompt).toContain("unbound")
  })

  test("extractCodeBlock and calculateSimilarity behave deterministically", () => {
    const fenced = "Here is the code:\n```sc\nmachine A { initial s\n state s }\n```"
    expect(extractCodeBlock(fenced)).toBe("machine A { initial s\n state s }")
    expect(calculateSimilarity("machine A { state s }", "machine A { state s }")).toBe(1)
    expect(calculateSimilarity("machine A {}", "data B { X }")).toBeLessThan(0.5)
  })

  test("every reference solution in STATECHART_EVAL_CASES passes syntax, structure, and behavioral checks", async () => {
    expect(STATECHART_EVAL_CASES.length).toBeGreaterThanOrEqual(5)
    for (const evalCase of STATECHART_EVAL_CASES) {
      const outcome = await scoreStatechartCandidate(evalCase, evalCase.referenceCode)
      expect(
        outcome.passed,
        `${evalCase.id} failed: diagnostics=${JSON.stringify(outcome.validation.diagnostics)}, behavioral=${JSON.stringify(outcome.behavioralFailures)}`,
      ).toBe(true)
      expect(outcome.score).toBe(1)
    }
  })
})

const door = STATECHART_EVAL_CASES[0]!
test.each([
  "after 30s -> unlocked",
  "after 1s -> locked // after 30s",
  "/* after 30s -> locked */",
])("rejects spoofed timer: %s", async (replacement) => {
  const result = await scoreStatechartCandidate(
    door,
    door.referenceCode.replace("after 30s -> locked", replacement),
  )
  expect(result.validation.ok).toBe(true)
  expect(result.passed).toBe(false)
  expect(result.score).toBeLessThan(1)
  expect(result.structuralFailures.join(" ")).toContain("after 30s")
})

test("missing required behavior is a failure, a structural-only case earns no behavior credit", async () => {
  const gate = STATECHART_EVAL_CASES[1]!
  const outcome = await scoreStatechartCandidate(
    { ...gate, behavioralChecks: [] },
    gate.referenceCode,
  )
  expect(outcome.passed).toBe(false)
  expect(outcome.behavioralFailures.join(" ")).toContain("required")
  expect(await scoreStatechartCandidate(door, door.referenceCode)).toMatchObject({
    behavior: "not-evaluated",
    behavioralScore: null,
  })
})

test.each([
  ["initial locked", "initial locked;", "syntaxValid"],
  ["on UNLOCK -> unlocked", "on UNLOCK -> unknown", "linkingValid"],
  ["initial locked", "", "staticValid"],
])("separates %s diagnostics for %s", async (from, to, phase) => {
  const result = await scoreStatechartCandidate(door, door.referenceCode.replace(from, to))
  expect(result).toMatchObject({
    [phase]: false,
    structure: "not-evaluated",
    behavior: "not-evaluated",
    passed: false,
  })
})

test("a comment cannot stand in for an exit hook even when rules still work", async () => {
  const session = STATECHART_EVAL_CASES[3]!
  const outcome = await scoreStatechartCandidate(
    session,
    session.referenceCode.replace("exit markExited", "// exit markExited"),
  )
  expect(outcome).toMatchObject({ structure: "failed", behavior: "passed", passed: false })
})

test("valid structure cannot mask a ruleset regression", async () => {
  const gate = STATECHART_EVAL_CASES[1]!
  const outcome = await scoreStatechartCandidate(
    gate,
    gate.referenceCode.replace("account_blocked", "wrong_reason"),
  )
  expect(outcome).toMatchObject({ structure: "passed", behavior: "failed", passed: false })
  expect(outcome.behavioralFailures[0]).toContain("wrong_reason")
})
