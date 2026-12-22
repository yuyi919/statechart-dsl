import { STATECHART_EVAL_CASES } from "./statechart.eval.js"
import {
  generateResponse,
  loadSystemPrompt,
  scoreStatechartCandidate,
  type StatechartEvalOutcome,
} from "./scoring.js"

function parseArgs(argv: readonly string[]): { mode: "reference" | "llm"; json: boolean } {
  let mode: "reference" | "llm" = "reference"
  let json = false
  for (const arg of argv) {
    if (arg === "--json") json = true
    if (arg === "--mode=llm") mode = "llm"
    if (arg === "--mode=reference") mode = "reference"
  }
  return { mode, json }
}

async function main(): Promise<void> {
  const { mode, json } = parseArgs(process.argv.slice(2))
  const systemPrompt = loadSystemPrompt()
  const outcomes: StatechartEvalOutcome[] = []

  for (const evalCase of STATECHART_EVAL_CASES) {
    const candidate =
      mode === "llm"
        ? await generateResponse(evalCase.prompt, { systemPrompt })
        : evalCase.referenceCode
    const outcome = await scoreStatechartCandidate(evalCase, candidate)
    outcomes.push(outcome)
  }

  const passedCount = outcomes.filter((o) => o.passed).length
  const passRate =
    outcomes.length === 0 ? 100 : Math.round((passedCount / outcomes.length) * 1000) / 10
  const avgScore =
    outcomes.length === 0
      ? 1
      : Math.round((outcomes.reduce((acc, o) => acc + o.score, 0) / outcomes.length) * 1000) / 1000

  const summary = {
    mode,
    total: outcomes.length,
    passed: passedCount,
    passRate,
    avgScore,
    outcomes,
  }

  if (json) {
    console.log(JSON.stringify(summary, null, 2))
  } else {
    console.log(
      `Statechart DSL Eval (${mode}): ${passedCount}/${outcomes.length} passed (${passRate}%, avg score ${avgScore})`,
    )
    for (const o of outcomes) {
      const status = o.passed ? "PASS" : "FAIL"
      console.log(
        `  [${status}] (${o.category}) ${o.id}: score=${o.score} syntax=${o.syntaxValid} linking=${o.linkingValid} static=${o.staticValid} structure=${o.structure} behavior=${o.behavior}`,
      )
      for (const f of [...o.structuralFailures, ...o.behavioralFailures]) {
        console.log(`      - ${f}`)
      }
      if (!o.validation.ok) {
        for (const d of o.validation.diagnostics) {
          console.log(`      - [${d.severity}] L${d.line}:${d.column} ${d.message}`)
        }
      }
    }
  }

  if (passedCount < outcomes.length) {
    process.exit(1)
  }
}

await main()
