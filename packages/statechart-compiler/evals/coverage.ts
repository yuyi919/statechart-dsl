import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { EmptyFileSystem, GrammarAST } from "langium"
import { LangiumDocumentAnalyzer } from "langium-ai-tools/analyzer"
import { parse } from "yaml"
import { createStatechartServices } from "../src/language/statechart-module.js"
import { collectCoverage } from "../src/runtime/grammar-coverage.js"

export function exampleCorpus() {
  const read = (file: string) => readFileSync(resolve(import.meta.dirname, "..", file), "utf8")
  const { examples } = parse(read("statechart.descriptor.yml")) as { examples: { file: string }[] }
  return examples.map(({ file }) => ({ name: file, source: read(file) }))
}

export async function analyzeCorpus(sources: readonly { name: string; source: string }[]) {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const analyzer = new LangiumDocumentAnalyzer(Statechart, {
    includeHiddenRules: true,
    includeImportedRules: false,
  })
  // Retain the denominator even when every input fails validation.
  const usage: Record<string, number> = {}
  // Langium inlines fragments. They have no independent CST node to count.
  const excluded = new Set<string>()
  for (const rule of Statechart.Grammar.rules) {
    if (rule.name === "WS" || (GrammarAST.isParserRule(rule) && (rule.entry || rule.fragment))) {
      excluded.add(rule.name)
    } else usage[rule.name] = 0
  }
  const domain = await collectCoverage(sources, Statechart, (doc) => {
    const { ruleUsage } = analyzer.collectSyntaxUsageStatistics(doc, Statechart.Grammar)
    for (const [key, count] of Object.entries(ruleUsage)) {
      if (!excluded.has(key)) usage[key] = (usage[key] ?? 0) + count
    }
  })
  const missing = Object.keys(usage).filter((key) => usage[key] === 0)
  const invalid = domain.perFile.filter((file) => !file.ok)
  return {
    scope: {
      valid: sources.length - invalid.length,
      total: sources.length,
      includeHiddenRules: true,
      excluded: [...excluded],
      invalid,
    },
    grammar: {
      total: Object.keys(usage).length,
      coveragePercent: analyzer.computeCoverage(usage),
      missing,
      usage,
      diversity: {
        entropy: analyzer.computeEntropy(usage),
        giniCoefficient: analyzer.computeGiniCoefficient(usage),
        simpsonIndex: analyzer.computeSimpsonIndex(usage),
      },
    },
    domain,
  }
}
