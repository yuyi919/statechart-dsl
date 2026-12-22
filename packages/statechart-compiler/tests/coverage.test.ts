import { analyzeCorpus, exampleCorpus } from "../evals/coverage.js"
import { expect, test } from "vite-plus/test"
import { analyzeStatechartGrammarCoverage } from "../src/runtime/grammar-coverage.js"

const broken = { name: "invalid", source: "/* ignored */ machine Bad { final alone }" }

test("invalid programs cannot add domain coverage", async () => {
  const report = await analyzeStatechartGrammarCoverage([broken])
  expect(report.covered).toEqual([])
  expect(report.perFile[0]).toMatchObject({ ok: false, covered: [] })
})

test("descriptor corpus covers grammar rules independently of domain features", async () => {
  const report = await analyzeCorpus(exampleCorpus())
  expect(report.scope).toMatchObject({ valid: 6, total: 6, invalid: [] })
  expect(report.grammar.missing).toEqual([])
  expect(report.grammar.total).toBe(83)
  expect(report.grammar.diversity.entropy).toBeGreaterThan(0)
  expect(report.domain.totalConstructs).toBe(46)
  expect(report.domain.missing).toEqual([])
})

test("invalid documents do not add hidden comments, frequencies or diversity", async () => {
  const valid = { name: "valid", source: "machine M { initial a state a }" }
  const report = await analyzeCorpus([valid, broken])
  expect(report.scope.invalid).toMatchObject([{ name: "invalid" }])
  expect(report.grammar).toEqual((await analyzeCorpus([valid])).grammar)
  expect(report.grammar.missing).toContain("ML_COMMENT")
})
