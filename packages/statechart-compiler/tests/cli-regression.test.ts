import { expect, test } from "vite-plus/test"
import { readJsonInput } from "../src/cli/cli-util.js"
import {
  analyzeStatechartGrammarCoverage,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"

test.each(["ctx", "extra"])(
  "eval rejects unknown input key %s instead of evaluating defaults",
  (key) => {
    const input = JSON.stringify({ [key]: { trust: 5 }, event: { type: "STIMULUS" } })
    const report = readJsonInput(input)
    expect.assert(!report.ok)
    expect(report.error).toContain(key)
    expect(report.error).toContain("context")
  },
)

test("eval accepts optional context and event with arbitrary nested fields", () => {
  const input = { context: { ctx: 42 }, event: { type: "GO", extra: true } }
  expect(readJsonInput(JSON.stringify(input))).toEqual({ ok: true, input })
  expect(readJsonInput("{}")).toEqual({ ok: true, input: { context: {}, event: {} } })
})

test("outline distinguishes leaf, nested, parallel and final states", async () => {
  const result = await outlineStatechartSource(`machine Flow {
 events { NEXT }
 initial draft
 state draft { on NEXT -> review }
 state review { initial child final child on NEXT -> active }
 parallel active { region checks { initial done final done } }
 final approved
 }`)
  expect(result.ok).toBe(true)
  expect(result.machines[0]?.states).toEqual([
    { name: "draft", kind: "atomic" },
    { name: "review", kind: "compound" },
    { name: "active", kind: "parallel" },
    { name: "approved", kind: "final" },
  ])
})

test("validate keeps the parsed name even on a semantic error", async () => {
  const invalid = await validateStatechartSource(
    "machine Approval { initial missing final approved }",
  )
  expect(invalid).toMatchObject({ ok: false, machineName: "Approval" })
  expect((await validateStatechartSource("")).machineName).toBeNull()
})

test.each([
  ["!", "RuleUnaryBang", "RuleUnaryNot"],
  ["not ", "RuleUnaryNot", "RuleUnaryBang"],
])("coverage distinguishes the %s spelling", async (op, hit, miss) => {
  const report = await analyzeStatechartGrammarCoverage([
    {
      name: "ready.sc",
      source: `machine Approval { facts { isReady = true } ruleset ready -> boolean { | ${op}facts.isReady => false _ => true } }`,
    },
  ])
  expect(report.perFile[0]?.ok).toBe(true)
  expect(report.covered).toContain(hit)
  expect(report.missing).toContain(miss)
})
