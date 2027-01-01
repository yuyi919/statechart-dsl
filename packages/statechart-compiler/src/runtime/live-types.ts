import type { $RuleInputError, $SkippedRule } from "./rule-dispatch.js"
import type { RuleStrategy } from "../language/generated/ast.js"

export type RuleStrategyKind = RuleStrategy

export interface LiveDiagnostic {
  readonly code?: string | number
  readonly severity: "error" | "warning" | "info"
  readonly message: string
  readonly line: number
  readonly column: number
  readonly endLine: number
  readonly endColumn: number
}

export interface LiveEvalInput {
  readonly context: Record<string, unknown>
  readonly event?: Record<string, unknown>
  /** Single-table input. The key is independent of the parameter's local name. */
  readonly arg?: unknown
  /** Batch inputs keyed by ruleset name. Skipped domains never read their values. */
  readonly args?: Readonly<Record<string, unknown>>
}

export interface LiveRuleArmTrace {
  readonly armIndex: number
  readonly ruleId: string
  readonly wildcard: boolean
  readonly bindings: Readonly<Record<string, unknown>>
  readonly result: unknown
  readonly sourceLine: number
}

export interface LiveRuleEvaluation<T = unknown> {
  readonly machine: string
  readonly ruleset: string
  readonly strategy: RuleStrategyKind
  readonly value: T
  readonly facts: Readonly<Record<string, unknown>>
  readonly matchedArms: readonly LiveRuleArmTrace[]
  readonly steps: number
}

/**
 * Pure data shape aligned with `@stateclause/reasoner` `FactBase.assert(predicate, source, meta)`
 * without introducing a direct workspace dependency on `@stateclause/reasoner`.
 */
export interface ReasonerFactSeed {
  readonly predicateName: string
  readonly args: readonly (string | number | boolean)[]
  readonly source: { readonly kind: "base"; readonly origin: string }
  readonly meta: {
    readonly tags?: readonly string[]
    readonly timestamp: number
  }
}

export interface LiveRuleOptions {
  readonly maxSteps?: number
  readonly version?: number
}

export interface RuleReport {
  readonly ok: boolean
  readonly facts: Readonly<Record<string, unknown>>
  readonly results: Readonly<Record<string, LiveRuleEvaluation>>
  readonly skipped: Readonly<Record<string, $SkippedRule>>
  readonly error?: string
  readonly inputError?: $RuleInputError
}
export interface RuleBundle {
  readonly version: number
  readonly source: string
  readonly machineName: string
  readonly mermaid: string
  readonly factNames: readonly string[]
  readonly rulesetNames: readonly string[]
  readonly warnings: readonly LiveDiagnostic[]
  evaluateFacts(input: LiveEvalInput, maxSteps?: number): Readonly<Record<string, unknown>>
  evaluateRuleset<T = unknown>(
    rulesetName: string,
    input: LiveEvalInput,
    maxSteps?: number,
  ): LiveRuleEvaluation<T>
  reportRuleset(rulesetName: string, input: LiveEvalInput, maxSteps?: number): RuleReport
  evaluateAll(input: LiveEvalInput, maxSteps?: number): RuleReport
}

export type LoadLiveRulesResult =
  | {
      readonly ok: true
      readonly bundle: RuleBundle
      readonly diagnostics: readonly LiveDiagnostic[]
      readonly warnings: readonly LiveDiagnostic[]
    }
  | {
      readonly ok: false
      readonly machineName: string | null
      readonly diagnostics: readonly LiveDiagnostic[]
      readonly errors: readonly LiveDiagnostic[]
      readonly warnings: readonly LiveDiagnostic[]
    }

export interface LiveRuleStoreSnapshot {
  readonly current: RuleBundle | null
  readonly version: number
  readonly historyDepth: number
  readonly lastDiagnostics: readonly LiveDiagnostic[]
}

export interface LiveRuleStore {
  apply(source: string): Promise<LoadLiveRulesResult>
  /** Restore the previous version and supersede pending applies. No history means no change and null. */
  rollback(): RuleBundle | null
  getCurrent(): RuleBundle | null
  snapshot(): LiveRuleStoreSnapshot
}
