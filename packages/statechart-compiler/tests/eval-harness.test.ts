import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vite-plus/test"
import { STATECHART_EVAL_CASES } from "../evals/statechart.eval.js"
import {
  calculateSimilarity,
  extractCodeBlock,
  loadSystemPrompt,
  scoreStatechartCandidate,
} from "../evals/utils.js"

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

describe("Statechart DSL descriptor, system prompt, and eval harness", () => {
  test("statechart.descriptor.yml references only existing local files", () => {
    const descPath = path.join(PKG_ROOT, "statechart.descriptor.yml")
    expect(fs.existsSync(descPath)).toBe(true)
    const text = fs.readFileSync(descPath, "utf-8")
    const pathMatches = text.matchAll(
      /(?:langium_config|grammar|module|scope_provider|path|file|src):\s*(\.{1,2}\/[^\s#]+)/g,
    )
    let checked = 0
    for (const m of pathMatches) {
      const rel = m[1]!
      const abs = path.resolve(PKG_ROOT, rel)
      expect(fs.existsSync(abs), `Descriptor path does not exist: ${rel}`).toBe(true)
      checked++
    }
    expect(checked).toBeGreaterThanOrEqual(10)
  })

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

  test("every reference solution in STATECHART_EVAL_CASES passes syntax, keyword, and behavioral checks", async () => {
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
