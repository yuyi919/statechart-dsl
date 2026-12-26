import { describe, expect, test } from "vite-plus/test"
import { STATECHART_EVAL_CASES } from "../evals/statechart.eval.js"
import {
  calculateSimilarity,
  extractCodeBlock,
  loadSystemPrompt,
  scoreStatechartCandidate,
} from "../evals/scoring.js"

describe("StateClause descriptor, system prompt, and eval harness", () => {
  test("loadSystemPrompt loads the aligned StateClause system prompt", () => {
    const prompt = loadSystemPrompt()
    expect(prompt).toContain("StateClause")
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
test("accepts a 30 second timer expressed in milliseconds", async () => {
  const result = await scoreStatechartCandidate(door, door.referenceCode.replace("30s", "30000ms"))
  expect(result.passed).toBe(true)
})
test.each([
  "after 30s -> unlocked",
  "after 29999ms -> locked",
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

test.each([
  [1, "granted", "denied"],
  [4, "cancelled", "headingOut"],
])("rejects swapped match targets for case %i", async (index, a, b) => {
  const sample = STATECHART_EVAL_CASES[index]!
  const code = sample.referenceCode
    .replace("=> " + a, "=> TEMP")
    .replace("=> " + b, "=> " + a)
    .replace("=> TEMP", "=> " + b)
  expect(await scoreStatechartCandidate(sample, code)).toMatchObject({
    structure: "failed",
    behavior: "passed",
    passed: false,
  })
})

test.each([
  [2, "intensity: number", "intensity: string"],
  [3, "token: string | null = null", 'token: string = "token"'],
  [1, "Deny(reason: string)", "Deny(reason: number)"],
])("rejects incompatible types before scoring case %i: %s", async (index, from, to) => {
  const sample = STATECHART_EVAL_CASES[index]!
  const code = sample.referenceCode.replace(from, to)
  expect(await scoreStatechartCandidate(sample, code)).toMatchObject({
    staticValid: false,
    structure: "not-evaluated",
    passed: false,
  })
  // Also exercise the structure check independently with type-correct consumers.
  const compatible = code
    .replace("event.intensity >= 70", 'event.intensity >= "70"')
    .replace("=> event.intensity", "=> 1")
    .replace("ctx.token is null", "ctx.token is string")
    .replace("logDeny(reason: string)", "logDeny(reason: number)")
    .replaceAll(/Verdict\.Deny\("[^"]+"\)/g, "Verdict.Deny(1)")
  expect(await scoreStatechartCandidate(sample, compatible)).toMatchObject({
    staticValid: true,
    structure: "failed",
    passed: false,
  })
})

test.each([
  [2, "fatigue: number = 40", "fatigue: number = 99"],
  [3, "token: string | null = null", 'token: string | null = "token"'],
])("checks the declared shape of case %i: %s", async (index, from, to) => {
  const sample = STATECHART_EVAL_CASES[index]!
  expect(
    await scoreStatechartCandidate(sample, sample.referenceCode.replace(from, to)),
  ).toMatchObject({ structure: "failed", passed: false })
})

test.each([true, false])(
  "duplicate gate behavior cannot replace the admin check, same ID %s",
  async (sameId) => {
    const gate = STATECHART_EVAL_CASES[1]!
    const first = gate.behavioralChecks![0]!
    const copy = sameId
      ? first
      : { ...gate.behavioralChecks![1]!, input: first.input, expectedValue: first.expectedValue }
    const result = await scoreStatechartCandidate(
      { ...gate, behavioralChecks: [first, copy] },
      gate.referenceCode.replace("_ => Verdict.Allow", '_ => Verdict.Deny("bad")'),
    )
    expect(result.passed).toBe(false)
    expect(result.behavioralScore).toBeLessThan(1)
    expect(result.behavioralFailures.join(" ")).toContain("Duplicate")
  },
)

test("a distinct extra assertion cannot replace a required ID", async () => {
  const gate = STATECHART_EVAL_CASES[1]!
  const checks = gate.behavioralChecks!.map((check) =>
    check.id === "admin" ? { ...check, id: "unrelated" } : check,
  )
  const result = await scoreStatechartCandidate(
    { ...gate, behavioralChecks: checks },
    gate.referenceCode,
  )
  expect(result.passed).toBe(false)
  expect(result.behavioralFailures).toContain("Missing required behavioral assertion: admin")
})

test("Friday decision uses the requested late threshold", async () => {
  const sample = STATECHART_EVAL_CASES[4]!
  const result = await scoreStatechartCandidate(
    sample,
    sample.referenceCode.replace("lateMinutes >= 20", "lateMinutes > 20"),
  )
  expect(result).toMatchObject({ behavior: "failed", passed: false })
})

test("targetless actions cannot satisfy required DoorLock destinations", async () => {
  const candidate = door.referenceCode
    .replace("initial locked", "actions { log } initial locked")
    .replace("LOCK -> locked", "LOCK / log")
    .replace("after 30s -> locked", "after 30s / log")
  const result = await scoreStatechartCandidate(door, candidate)
  expect(result.validation.ok).toBe(true)
  expect(result.structuralFailures).toEqual([
    "unlocked on LOCK -> locked",
    "unlocked after 30s -> locked",
  ])
})

test("internal events cannot replace required public triggers", async () => {
  const candidate = door.referenceCode.replace("events {", "internalEvents {")
  const result = await scoreStatechartCandidate(door, candidate)
  expect(result.validation.ok).toBe(true)
  expect(result.structuralFailures).toContain("locked on UNLOCK -> unlocked")
})

test("an emitted event cannot replace a required host action", async () => {
  const gate = STATECHART_EVAL_CASES[1]!
  const candidate = gate.referenceCode
    .replace("actions {", "emitted {")
    .replace("/ logDeny", "/ emit logDeny")
  const result = await scoreStatechartCandidate(gate, candidate)
  expect(result.validation.ok).toBe(true)
  expect(result.structuralFailures).toContain("Verdict.Deny(reason) / logDeny(reason)")
})
