// These two directories already mix several capabilities. Remove entries as
// their owners move into subdirectories. File counts would allow substitutions.
const existing = {
  language: `
    alias-cycles builtin-adt builtin-predicates call-values child-invokes choice
    completion-events completion-names completion-patterns completion-rules completion-values
    constructors duration editor-preview editor-symbols error-binding event-domains
    event-references fact-types facts-utils initial-values machine-analysis machine-values
    main mermaid missing-event-field module-symbols numeric numeric-validation operations
    optional-events pattern-coverage predicates quick-fix-preview render-type rule-checks
    rule-types rule-values ruleset-guard ruleset-result state-entry statechart-code-actions
    statechart-completion statechart-document-validator statechart-formatter statechart-hover
    statechart-module statechart-scope statechart-semantic-tokens statechart-validator
    symbol-links symbol-rename symbol-types transition-values value-patterns value-scope
    value-symbols value-types`
    .trim()
    .split(/\s+/),
  runtime: `
    agent-tools control-expressions diagnostics error-guards eval-input grammar-coverage
    host-contract live-loader live-machine live-rules live-types machine-api machine-core
    machine-protocol outline-contracts reasoner-facts rule-arguments rule-dispatch
    rule-evaluator rule-option rule-payload rule-scalar rule-store structure`
    .trim()
    .split(/\s+/),
}

export function layoutViolations(
  files: readonly string[],
  baseline: Readonly<Record<string, readonly string[]>> = existing,
): string[] {
  const issues: string[] = []
  for (const [area, names] of Object.entries(baseline)) {
    const remaining = new Set(names.map((name) => area + "/" + name + ".ts"))
    for (const file of files) {
      if (!file.startsWith(area + "/") || file.split("/").length !== 2) continue
      if (!remaining.delete(file)) {
        issues.push(
          file + " — extend the owner or group the capability under " + area + "/<capability>/",
        )
      }
    }
    for (const file of remaining) issues.push(file + " — remove the obsolete layout exception")
  }
  return issues
}
