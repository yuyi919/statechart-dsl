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
  expect(report.scope).toMatchObject({ valid: 10, total: 10, invalid: [] })
  expect(report.grammar.missing).toEqual([])
  for (const fragment of ["EdgeTarget", "InitialState"]) {
    expect(report.scope.excluded).toContain(fragment)
    expect(report.grammar.usage).not.toHaveProperty(fragment)
  }
  expect(report.grammar.total).toBe(91)
  expect(report.grammar.diversity.entropy).toBeGreaterThan(0)
  expect(report.domain.totalConstructs).toBe(59)
  expect(report.domain.missing).toEqual([])
  const checkout = report.domain.perFile.find((f) => f.name.endsWith("child-checkout.sc"))
  expect(checkout?.covered).toEqual(expect.arrayContaining(["ChildInvoke", "Invoke"]))
  const routing = report.domain.perFile.find((f) => f.name.endsWith("payment-routing.sc"))
  expect(routing?.covered).toEqual(
    expect.arrayContaining([
      "ChoiceRuleset",
      "ChoiceContext",
      "CompoundCompletion",
      "ParallelCompletion",
    ]),
  )
  const status = report.domain.perFile.find((f) => f.name.endsWith("payment-status.sc"))
  expect(status?.covered).toEqual(
    expect.arrayContaining([
      "StateInput",
      "StateRefinement",
      "InitialArguments",
      "TargetArguments",
    ]),
  )
  const payment = report.domain.perFile.find((f) => f.name.endsWith("payment-receipt.sc"))
  expect(payment?.covered).toEqual(
    expect.arrayContaining(["InputSection", "OutputSection", "FinalOutput", "Assignment"]),
  )
})

test("invalid documents do not add hidden comments, frequencies or diversity", async () => {
  const valid = { name: "valid", source: "machine M { initial a state a }" }
  const report = await analyzeCorpus([valid, broken])
  expect(report.scope.invalid).toMatchObject([{ name: "invalid" }])
  expect(report.grammar).toEqual((await analyzeCorpus([valid])).grammar)
  expect(report.grammar.missing).toContain("ML_COMMENT")
})

test("ordinary identifiers do not count as input, output or assignment", async () => {
  const report = await analyzeStatechartGrammarCoverage([
    { name: "legacy", source: "machine input { actions { assign } initial output final output }" },
  ])
  expect(report.covered).toEqual(["ActionsSection", "FinalState"])
})
