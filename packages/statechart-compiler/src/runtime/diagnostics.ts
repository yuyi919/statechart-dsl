import type { LangiumDocument } from "langium"
import type { LiveDiagnostic } from "./live-types.js"

// Validation already includes lexer and parser errors. Preserve independent
// diagnostics at the same location and use one-based, end-exclusive ranges.
export function normalizeDiagnostics(
  document: Pick<LangiumDocument, "diagnostics">,
): readonly LiveDiagnostic[] {
  return Object.freeze(
    (document.diagnostics ?? []).map((diag): LiveDiagnostic =>
      Object.freeze({
        ...(diag.code !== undefined && { code: diag.code }),
        severity: diag.severity === 1 ? "error" : diag.severity === 2 ? "warning" : "info",
        message: typeof diag.message === "string" ? diag.message : diag.message.value,
        line: diag.range.start.line + 1,
        column: diag.range.start.character + 1,
        endLine: diag.range.end.line + 1,
        endColumn: diag.range.end.character + 1,
      }),
    ),
  )
}

export interface SourceDiagnostics {
  readonly machineName: string | null
  readonly diagnostics: readonly LiveDiagnostic[]
  readonly errorCount: number
  readonly warningCount: number
}

export function sourceDiagnostics(
  machineName: string | null,
  diagnostics: readonly LiveDiagnostic[],
): SourceDiagnostics {
  return {
    machineName,
    diagnostics,
    errorCount: diagnostics.filter((d) => d.severity === "error").length,
    warningCount: diagnostics.filter((d) => d.severity === "warning").length,
  }
}
