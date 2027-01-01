import type { LangiumDocument } from "langium"
import type { Model } from "../language/generated/ast.js"
import { withSourceDocument } from "../language/workspace/temporary-document.js"
import { normalizeDiagnostics } from "./diagnostics.js"
import type { LiveDiagnostic, LiveRuleOptions, LoadLiveRulesResult } from "./live-types.js"
import { createImmutableRuleBundle } from "./rule-evaluator.js"

export const DEFAULT_MAX_STEPS = 10_000

export async function loadLiveRules(
  source: string,
  options?: LiveRuleOptions,
): Promise<LoadLiveRulesResult> {
  return withSourceDocument(source, (doc) => loadLiveDocument(doc, options))
}

export function loadLiveDocument(
  doc: LangiumDocument<Model>,
  options?: LiveRuleOptions,
): LoadLiveRulesResult {
  const source = doc.textDocument.getText()
  const diagnostics = normalizeDiagnostics(doc)
  const errors = diagnostics.filter((d) => d.severity === "error")
  const warnings = diagnostics.filter((d) => d.severity === "warning")

  const model = doc.parseResult.value
  const machine = model.machines[0]
  if (errors.length > 0 || !machine) {
    if (!machine && errors.length === 0) {
      const missingErr: LiveDiagnostic = {
        severity: "error",
        message: "No 'machine' declaration found in source.",
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: 1,
      }
      return {
        ok: false,
        machineName: null,
        diagnostics: [missingErr, ...diagnostics],
        errors: [missingErr],
        warnings,
      }
    }
    return {
      ok: false,
      machineName: machine?.name || null,
      diagnostics: Object.freeze(diagnostics),
      errors: Object.freeze(errors),
      warnings: Object.freeze(warnings),
    }
  }

  const bundle = createImmutableRuleBundle(
    model,
    machine,
    source,
    warnings,
    options?.version ?? 1,
    options?.maxSteps ?? DEFAULT_MAX_STEPS,
  )
  return {
    ok: true,
    bundle,
    diagnostics: Object.freeze(diagnostics),
    warnings: Object.freeze(warnings),
  }
}
