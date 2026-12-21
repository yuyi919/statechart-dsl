import { EmptyFileSystem, URI } from "langium"
import { collectMachineFacts, sortFactsTopologically } from "../language/facts-utils.js"
import {
  isBooleanLiteral,
  isCallOrPathValue,
  isConstructorPattern,
  isDataDecl,
  isLiteralPattern,
  isLiteralValue,
  isNamedPatternArg,
  isNewtypeDecl,
  isNullValue,
  isNumberLiteral,
  isPositionalPatternArg,
  isRecordPattern,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  isStringLiteral,
  isWildcardPattern,
  type DataDecl,
  type FactDecl,
  type Literal,
  type Machine,
  type Model,
  type NewtypeDecl,
  type Pattern,
  type RuleArm,
  type RuleExpr,
  type RulesetDecl,
  type ValueExpr,
} from "../language/generated/ast.js"
import { compileMachineToMermaid } from "../language/mermaid.js"
import { createStatechartServices, type StatechartServices } from "../language/statechart-module.js"

export type RuleStrategyKind = "first" | "collect" | "sum" | "max"

export interface LiveDiagnostic {
  readonly severity: "error" | "warning" | "info"
  readonly message: string
  readonly line: number
  readonly column: number
  readonly endLine: number
  readonly endColumn: number
}

export interface LiveEvalInput {
  readonly context: Record<string, unknown>
  readonly event: Record<string, unknown>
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
 * Pure data shape aligned with `@starter/reasoner` `FactBase.assert(predicate, source, meta)`
 * without introducing a direct workspace dependency on `@starter/reasoner`.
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
  evaluateAll(input: LiveEvalInput, maxSteps?: number): Readonly<Record<string, LiveRuleEvaluation>>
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
  rollback(): RuleBundle | null
  getCurrent(): RuleBundle | null
  snapshot(): LiveRuleStoreSnapshot
}

export class RuleStepLimitError extends Error {
  readonly maxSteps: number
  constructor(maxSteps: number) {
    super(`Rule evaluation exceeded maximum step budget (${maxSteps}).`)
    this.name = "RuleStepLimitError"
    this.maxSteps = maxSteps
  }
}

interface StepBudget {
  count: number
  readonly maxSteps: number
}

interface RuntimeTypeTable {
  readonly dataDecls: ReadonlyMap<string, DataDecl>
  readonly newtypeDecls: ReadonlyMap<string, NewtypeDecl>
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"])
const DEFAULT_MAX_STEPS = 10_000

let sharedRuntime: {
  shared: ReturnType<typeof createStatechartServices>["shared"]
  Statechart: StatechartServices
} | null = null
let liveDocCounter = 0

function getRuntimeServices() {
  if (!sharedRuntime) {
    sharedRuntime = createStatechartServices(EmptyFileSystem)
  }
  return sharedRuntime
}

function tick(budget: StepBudget): void {
  budget.count += 1
  if (budget.count > budget.maxSteps) {
    throw new RuleStepLimitError(budget.maxSteps)
  }
}

export async function loadLiveRules(
  source: string,
  options?: LiveRuleOptions,
): Promise<LoadLiveRulesResult> {
  const { shared } = getRuntimeServices()
  const uri = URI.parse(`memory:///live-rule-${++liveDocCounter}.sc`)
  const doc = shared.workspace.LangiumDocumentFactory.fromString<Model>(source, uri)
  shared.workspace.LangiumDocuments.addDocument(doc)

  try {
    await shared.workspace.DocumentBuilder.build([doc], { validation: true })

    const diagnostics: LiveDiagnostic[] = []

    for (const lexErr of doc.parseResult.lexerErrors) {
      diagnostics.push({
        severity: "error",
        message: lexErr.message,
        line: lexErr.line ?? 1,
        column: lexErr.column ?? 1,
        endLine: lexErr.line ?? 1,
        endColumn: (lexErr.column ?? 1) + Math.max(1, lexErr.length),
      })
    }

    for (const parseErr of doc.parseResult.parserErrors) {
      const tok = parseErr.token
      diagnostics.push({
        severity: "error",
        message: parseErr.message,
        line: tok.startLine ?? 1,
        column: tok.startColumn ?? 1,
        endLine: tok.endLine ?? tok.startLine ?? 1,
        endColumn: tok.endColumn ?? tok.startColumn ?? 1,
      })
    }

    for (const diag of doc.diagnostics ?? []) {
      const severity: LiveDiagnostic["severity"] =
        diag.severity === 1 ? "error" : diag.severity === 2 ? "warning" : "info"
      const message = typeof diag.message === "string" ? diag.message : String(diag.message)
      diagnostics.push({
        severity,
        message,
        line: diag.range.start.line + 1,
        column: diag.range.start.character + 1,
        endLine: diag.range.end.line + 1,
        endColumn: diag.range.end.character + 1,
      })
    }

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
          diagnostics: [missingErr, ...diagnostics],
          errors: [missingErr],
          warnings,
        }
      }
      return {
        ok: false,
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
  } finally {
    shared.workspace.LangiumDocuments.deleteDocument(uri)
  }
}

const DEFAULT_MAX_HISTORY = 20

export function createLiveRuleStore(options?: {
  maxSteps?: number
  maxHistory?: number
}): LiveRuleStore {
  const maxSteps = options?.maxSteps ?? DEFAULT_MAX_STEPS
  const maxHistory = Math.max(1, options?.maxHistory ?? DEFAULT_MAX_HISTORY)
  let current: RuleBundle | null = null
  let version = 0
  const history: RuleBundle[] = []
  let lastDiagnostics: readonly LiveDiagnostic[] = Object.freeze([])
  let pendingQueue: Promise<unknown> = Promise.resolve()

  return {
    apply(source: string): Promise<LoadLiveRulesResult> {
      const run = async (): Promise<LoadLiveRulesResult> => {
        const nextVersion = version + 1
        const result = await loadLiveRules(source, { maxSteps, version: nextVersion })
        lastDiagnostics = result.diagnostics
        if (result.ok) {
          if (current) {
            history.push(current)
            if (history.length > maxHistory) {
              history.splice(0, history.length - maxHistory)
            }
          }
          current = result.bundle
          version = nextVersion
        }
        return result
      }
      const next = pendingQueue.then(run, run)
      pendingQueue = next.catch(() => undefined)
      return next
    },
    rollback(): RuleBundle | null {
      const prev = history.pop() ?? null
      if (prev) {
        current = prev
      }
      return current
    },
    getCurrent(): RuleBundle | null {
      return current
    },
    snapshot(): LiveRuleStoreSnapshot {
      return Object.freeze({
        current,
        version,
        historyDepth: history.length,
        lastDiagnostics,
      })
    },
  }
}

export function toReasonerFacts(
  evaluation: LiveRuleEvaluation,
  options?: { readonly subject?: string; readonly timestamp?: number },
): readonly ReasonerFactSeed[] {
  const subject = options?.subject ?? "user"
  const timestamp = options?.timestamp ?? Date.now()
  const seeds: ReasonerFactSeed[] = []

  // Derived boolean/scalar facts from the stratified facts block
  for (const [factName, factVal] of Object.entries(evaluation.facts)) {
    if (
      typeof factVal === "boolean" ||
      typeof factVal === "number" ||
      typeof factVal === "string"
    ) {
      seeds.push({
        predicateName: `fact_${factName}`,
        args: [subject, factVal],
        source: { kind: "base", origin: `statechart:${evaluation.machine}.facts.${factName}` },
        meta: { timestamp },
      })
    }
  }

  // Matched rule arms with stable ruleId
  for (const arm of evaluation.matchedArms) {
    const res = arm.result
    if (typeof res === "string" || typeof res === "number" || typeof res === "boolean") {
      seeds.push({
        predicateName: evaluation.ruleset,
        args: [subject, res],
        source: { kind: "base", origin: `statechart:${evaluation.machine}.${arm.ruleId}` },
        meta: {
          tags: [evaluation.strategy, arm.ruleId],
          timestamp,
        },
      })
    } else if (res && typeof res === "object" && "_tag" in res) {
      const tag = String((res as { _tag: unknown })._tag)
      const args: Array<string | number | boolean> = [subject, tag]
      for (const [k, v] of Object.entries(res as Record<string, unknown>)) {
        if (k === "_tag" || k === "_adt") continue
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
          args.push(v)
        }
      }
      seeds.push({
        predicateName: evaluation.ruleset,
        args,
        source: { kind: "base", origin: `statechart:${evaluation.machine}.${arm.ruleId}` },
        meta: {
          tags: [evaluation.strategy, arm.ruleId, tag],
          timestamp,
        },
      })
    }
  }

  return Object.freeze(seeds)
}

function createImmutableRuleBundle(
  model: Model,
  machine: Machine,
  source: string,
  warnings: readonly LiveDiagnostic[],
  version: number,
  defaultMaxSteps: number,
): RuleBundle {
  const types = buildRuntimeTypeTable(model, machine)
  const factSort = sortFactsTopologically(collectMachineFacts(machine))
  if (factSort.cycles.length > 0) {
    throw new Error(
      `Cyclic dependency detected in facts for machine '${machine.name}': ${factSort.cycles.map((c) => c.join(" -> ")).join("; ")}`,
    )
  }
  const orderedFacts = factSort.ordered
  const rulesetMap = new Map<string, RulesetDecl>()
  for (const rs of machine.rulesets) {
    rulesetMap.set(rs.name, rs)
  }
  const mermaid = compileMachineToMermaid(machine)
  const factNames = Object.freeze(orderedFacts.map((f) => f.name))
  const rulesetNames = Object.freeze(machine.rulesets.map((r) => r.name))
  const frozenWarnings = Object.freeze([...warnings])

  const computeFactsWithBudget = (
    input: LiveEvalInput,
    budget: StepBudget,
  ): Record<string, unknown> => {
    const facts: Record<string, unknown> = {}
    for (const fact of orderedFacts) {
      tick(budget)
      facts[fact.name] = evaluateFactExpr(fact, input, facts, types, budget)
    }
    return facts
  }

  const evaluateRuleset = <T = unknown>(
    rulesetName: string,
    input: LiveEvalInput,
    maxSteps = defaultMaxSteps,
  ): LiveRuleEvaluation<T> => {
    const ruleset = rulesetMap.get(rulesetName)
    if (!ruleset) {
      throw new Error(`Unknown ruleset '${rulesetName}' in machine '${machine.name}'.`)
    }
    const budget: StepBudget = { count: 0, maxSteps }
    const facts = computeFactsWithBudget(input, budget)
    const strategy = (ruleset.strategy ?? "first") as RuleStrategyKind

    if (strategy === "first") {
      for (let i = 0; i < ruleset.arms.length; i++) {
        tick(budget)
        const arm = ruleset.arms[i]!
        const hit = evaluateRuleArm(arm, input, facts, types, budget)
        if (hit.matched) {
          const trace: LiveRuleArmTrace = Object.freeze({
            armIndex: i,
            ruleId: `${ruleset.name}#${i}`,
            wildcard: Boolean(arm.wildcard),
            bindings: Object.freeze(hit.bindings),
            result: hit.value,
            sourceLine: (arm.$cstNode?.range.start.line ?? 0) + 1,
          })
          return Object.freeze({
            machine: machine.name,
            ruleset: ruleset.name,
            strategy,
            value: hit.value as T,
            facts: Object.freeze(facts),
            matchedArms: Object.freeze([trace]),
            steps: budget.count,
          })
        }
      }
      throw new Error(`Non-exhaustive ruleset: ${ruleset.name}`)
    }

    const matchedArms: LiveRuleArmTrace[] = []
    let fallbackArm: { arm: RuleArm; index: number } | undefined

    for (let i = 0; i < ruleset.arms.length; i++) {
      tick(budget)
      const arm = ruleset.arms[i]!
      if (arm.wildcard) {
        if (!fallbackArm) fallbackArm = { arm, index: i }
        continue
      }
      const hit = evaluateRuleArm(arm, input, facts, types, budget)
      if (hit.matched) {
        matchedArms.push(
          Object.freeze({
            armIndex: i,
            ruleId: `${ruleset.name}#${i}`,
            wildcard: false,
            bindings: Object.freeze(hit.bindings),
            result: hit.value,
            sourceLine: (arm.$cstNode?.range.start.line ?? 0) + 1,
          }),
        )
      }
    }

    if (matchedArms.length === 0 && fallbackArm) {
      tick(budget)
      const fallbackVal = evaluateValueExpr(fallbackArm.arm.result, input, facts, {}, types, budget)
      matchedArms.push(
        Object.freeze({
          armIndex: fallbackArm.index,
          ruleId: `${ruleset.name}#${fallbackArm.index}`,
          wildcard: true,
          bindings: Object.freeze({}),
          result: fallbackVal,
          sourceLine: (fallbackArm.arm.$cstNode?.range.start.line ?? 0) + 1,
        }),
      )
    }

    let value: unknown
    if (strategy === "collect") {
      value = matchedArms.map((m) => m.result)
    } else if (strategy === "sum") {
      value = matchedArms.reduce((acc, m) => acc + Number(m.result), 0)
    } else {
      value =
        matchedArms.length > 0
          ? matchedArms.reduce((acc, m) => {
              const n = Number(m.result)
              return n > acc ? n : acc
            }, Number(matchedArms[0]!.result))
          : 0
    }

    return Object.freeze({
      machine: machine.name,
      ruleset: ruleset.name,
      strategy,
      value: value as T,
      facts: Object.freeze(facts),
      matchedArms: Object.freeze(matchedArms),
      steps: budget.count,
    })
  }

  return Object.freeze({
    version,
    source,
    machineName: machine.name,
    mermaid,
    factNames,
    rulesetNames,
    warnings: frozenWarnings,
    evaluateFacts(input: LiveEvalInput, maxSteps = defaultMaxSteps) {
      const budget: StepBudget = { count: 0, maxSteps }
      return Object.freeze(computeFactsWithBudget(input, budget))
    },
    evaluateRuleset,
    evaluateAll(input: LiveEvalInput, maxSteps = defaultMaxSteps) {
      const out: Record<string, LiveRuleEvaluation> = {}
      for (const name of rulesetNames) {
        out[name] = evaluateRuleset(name, input, maxSteps)
      }
      return Object.freeze(out)
    },
  })
}

function buildRuntimeTypeTable(model: Model, machine: Machine): RuntimeTypeTable {
  const dataDecls = new Map<string, DataDecl>()
  const newtypeDecls = new Map<string, NewtypeDecl>()
  for (const decl of [...model.declarations, ...machine.typeDecls]) {
    if (isDataDecl(decl)) dataDecls.set(decl.name, decl)
    else if (isNewtypeDecl(decl)) newtypeDecls.set(decl.name, decl)
  }
  return { dataDecls, newtypeDecls }
}

function evaluateFactExpr(
  fact: FactDecl,
  input: LiveEvalInput,
  facts: Record<string, unknown>,
  types: RuntimeTypeTable,
  budget: StepBudget,
): unknown {
  const direct = unwrapDirectCompareOrMatch(fact.expr)
  if (direct && !direct.isMatch && !direct.compOp) {
    return evaluateValueExpr(direct.subject, input, facts, {}, types, budget)
  }
  return evaluateRuleExpr(fact.expr, input, facts, {}, types, budget)
}

function evaluateRuleArm(
  arm: RuleArm,
  input: LiveEvalInput,
  facts: Record<string, unknown>,
  types: RuntimeTypeTable,
  budget: StepBudget,
): { matched: boolean; bindings: Record<string, unknown>; value?: unknown } {
  if (arm.wildcard) {
    const value = evaluateValueExpr(arm.result, input, facts, {}, types, budget)
    return { matched: true, bindings: {}, value }
  }
  if (!arm.condition) {
    return { matched: false, bindings: {} }
  }

  // Top-level `subject is Pattern (where ...)?` exposes bindings to `result`
  const direct = unwrapDirectCompareOrMatch(arm.condition)
  if (direct && direct.isMatch && direct.pattern) {
    const subjVal = evaluateValueExpr(direct.subject, input, facts, {}, types, budget)
    const bindings: Record<string, unknown> = {}
    if (!matchPattern(subjVal, direct.pattern, bindings, types, budget)) {
      return { matched: false, bindings: {} }
    }
    if (direct.whereClause) {
      const passed = evaluateRuleExpr(direct.whereClause, input, facts, bindings, types, budget)
      if (!passed) return { matched: false, bindings: {} }
    }
    const value = evaluateValueExpr(arm.result, input, facts, bindings, types, budget)
    return { matched: true, bindings, value }
  }

  const matched = evaluateRuleExpr(arm.condition, input, facts, {}, types, budget)
  if (!matched) {
    return { matched: false, bindings: {} }
  }
  const value = evaluateValueExpr(arm.result, input, facts, {}, types, budget)
  return { matched: true, bindings: {}, value }
}

function unwrapDirectCompareOrMatch(expr: unknown):
  | {
      subject: ValueExpr
      isMatch?: boolean
      pattern?: Pattern
      whereClause?: RuleExpr
      compOp?: string
      right?: ValueExpr
    }
  | undefined {
  if (isRuleCompareOrMatch(expr as never)) {
    return expr as {
      subject: ValueExpr
      isMatch?: boolean
      pattern?: Pattern
      whereClause?: RuleExpr
      compOp?: string
      right?: ValueExpr
    }
  }
  if (typeof expr === "object" && expr !== null && "left" in expr && !("op" in expr)) {
    return unwrapDirectCompareOrMatch((expr as { left: unknown }).left)
  }
  return undefined
}

function evaluateRuleExpr(
  expr: unknown,
  input: LiveEvalInput,
  facts: Record<string, unknown>,
  locals: Record<string, unknown>,
  types: RuntimeTypeTable,
  budget: StepBudget,
): boolean {
  tick(budget)
  if (isRuleBinaryExpr(expr as never)) {
    const bin = expr as { left: unknown; op: string; right: unknown }
    if (bin.op === "and") {
      return (
        evaluateRuleExpr(bin.left, input, facts, locals, types, budget) &&
        evaluateRuleExpr(bin.right, input, facts, locals, types, budget)
      )
    }
    return (
      evaluateRuleExpr(bin.left, input, facts, locals, types, budget) ||
      evaluateRuleExpr(bin.right, input, facts, locals, types, budget)
    )
  }
  if (isRuleUnaryNot(expr as never)) {
    const un = expr as { operand: unknown }
    return !evaluateRuleExpr(un.operand, input, facts, locals, types, budget)
  }
  if (isRuleCompareOrMatch(expr as never)) {
    const cm = expr as {
      subject: ValueExpr
      isMatch?: boolean
      pattern?: Pattern
      whereClause?: RuleExpr
      compOp?: string
      right?: ValueExpr
    }
    const subj = evaluateValueExpr(cm.subject, input, facts, locals, types, budget)
    if (cm.isMatch && cm.pattern) {
      const innerBindings: Record<string, unknown> = { ...locals }
      if (!matchPattern(subj, cm.pattern, innerBindings, types, budget)) {
        return false
      }
      if (cm.whereClause) {
        return evaluateRuleExpr(cm.whereClause, input, facts, innerBindings, types, budget)
      }
      return true
    }
    if (cm.compOp && cm.right) {
      const rhs = evaluateValueExpr(cm.right, input, facts, locals, types, budget)
      switch (cm.compOp) {
        case "==":
          return subj === rhs
        case "!=":
          return subj !== rhs
        case ">=":
          return typeof subj === "string" && typeof rhs === "string"
            ? subj >= rhs
            : Number(subj) >= Number(rhs)
        case "<=":
          return typeof subj === "string" && typeof rhs === "string"
            ? subj <= rhs
            : Number(subj) <= Number(rhs)
        case ">":
          return typeof subj === "string" && typeof rhs === "string"
            ? subj > rhs
            : Number(subj) > Number(rhs)
        case "<":
          return typeof subj === "string" && typeof rhs === "string"
            ? subj < rhs
            : Number(subj) < Number(rhs)
        default:
          return false
      }
    }
    return Boolean(subj)
  }
  if (typeof expr === "object" && expr !== null && "left" in expr) {
    return evaluateRuleExpr((expr as { left: unknown }).left, input, facts, locals, types, budget)
  }
  return false
}

function matchPattern(
  value: unknown,
  pattern: Pattern,
  bindings: Record<string, unknown>,
  types: RuntimeTypeTable,
  budget: StepBudget,
): boolean {
  tick(budget)
  if (isWildcardPattern(pattern)) {
    return true
  }
  if (isLiteralPattern(pattern)) {
    if (pattern.isNull) return value === null
    return pattern.value ? value === evaluateLiteral(pattern.value) : false
  }
  if (isRecordPattern(pattern)) {
    if (typeof value !== "object" || value === null || "_tag" in value) {
      return false
    }
    const rec = value as Record<string, unknown>
    for (const field of pattern.fields) {
      if (FORBIDDEN_KEYS.has(field.name) || !Object.prototype.hasOwnProperty.call(rec, field.name)) {
        return false
      }
      const fieldVal = rec[field.name]
      if (field.pattern) {
        if (!matchPattern(fieldVal, field.pattern, bindings, types, budget)) {
          return false
        }
      } else {
        bindings[field.name] = fieldVal
      }
    }
    return true
  }
  if (isConstructorPattern(pattern)) {
    const parts = pattern.name.split(".")
    if (parts.length === 2) {
      const [dataName, variantName] = parts as [string, string]
      if (
        typeof value !== "object" ||
        value === null ||
        (value as Record<string, unknown>)._adt !== dataName ||
        (value as Record<string, unknown>)._tag !== variantName
      ) {
        return false
      }
      const dataDecl = types.dataDecls.get(dataName)
      const variant = dataDecl?.variants.find((v) => v.name === variantName)
      const rec = value as Record<string, unknown>
      for (let idx = 0; idx < pattern.args.length; idx++) {
        const arg = pattern.args[idx]!
        if (isNamedPatternArg(arg)) {
          if (FORBIDDEN_KEYS.has(arg.fieldName)) return false
          if (!matchPattern(rec[arg.fieldName], arg.pattern, bindings, types, budget)) {
            return false
          }
        } else if (isPositionalPatternArg(arg)) {
          const paramName = variant?.params[idx]?.name ?? `arg${idx}`
          const fieldVal = rec[paramName]
          if (arg.literal) {
            if (fieldVal !== evaluateLiteral(arg.literal)) return false
          } else if (arg.binding) {
            bindings[arg.binding] = fieldVal
          }
        }
      }
      return true
    }

    const singleName = parts[0]
    if (singleName && types.newtypeDecls.has(singleName)) {
      if (
        typeof value !== "object" ||
        value === null ||
        (value as Record<string, unknown>)._tag !== singleName
      ) {
        return false
      }
      const innerVal = (value as Record<string, unknown>).value
      const firstArg = pattern.args[0]
      if (firstArg && isPositionalPatternArg(firstArg)) {
        if (firstArg.literal) {
          if (innerVal !== evaluateLiteral(firstArg.literal)) return false
        } else if (firstArg.binding) {
          bindings[firstArg.binding] = innerVal
        }
      }
      return true
    }

    if (singleName === "string" || singleName === "number" || singleName === "boolean") {
      return typeof value === singleName
    }

    return (
      typeof value === "object" &&
      value !== null &&
      (value as Record<string, unknown>)._tag === singleName
    )
  }
  return false
}

function evaluateValueExpr(
  expr: ValueExpr,
  input: LiveEvalInput,
  facts: Record<string, unknown>,
  locals: Record<string, unknown>,
  types: RuntimeTypeTable,
  budget: StepBudget,
): unknown {
  tick(budget)
  if (isLiteralValue(expr)) {
    return evaluateLiteral(expr.value)
  }
  if (isNullValue(expr)) {
    return null
  }
  if (isCallOrPathValue(expr)) {
    const rawPath = expr.path
    if (expr.isCall) {
      const argVals = expr.args.map((a) =>
        evaluateValueExpr(a, input, facts, locals, types, budget),
      )
      const parts = rawPath.split(".")
      if (parts.length === 2) {
        const [dataName, variantName] = parts as [string, string]
        const dataDecl = types.dataDecls.get(dataName)
        const variant = dataDecl?.variants.find((v) => v.name === variantName)
        const obj: Record<string, unknown> = { _adt: dataName, _tag: variantName }
        variant?.params.forEach((p, idx) => {
          obj[p.name] = argVals[idx]
        })
        return Object.freeze(obj)
      }
      if (parts.length === 1 && types.newtypeDecls.has(rawPath)) {
        return Object.freeze({ _tag: rawPath, value: argVals[0] })
      }
      throw new Error(`Unsupported function call '${rawPath}' in safe browser rule runtime.`)
    }

    if (rawPath.startsWith("ctx.")) {
      return readPath(input.context, rawPath.slice(4))
    }
    if (rawPath.startsWith("event.")) {
      return readPath(input.event, rawPath.slice(6))
    }
    if (rawPath.startsWith("facts.")) {
      return readPath(facts, rawPath.slice(6))
    }

    const parts = rawPath.split(".")
    const root = parts[0] ?? ""
    if (root in locals) {
      return parts.length === 1 ? locals[root] : readPath(locals[root], parts.slice(1).join("."))
    }
    if (parts.length === 2 && types.dataDecls.has(root)) {
      return Object.freeze({ _adt: root, _tag: parts[1] })
    }
    return undefined
  }
  return undefined
}

function readPath(target: unknown, dotPath: string): unknown {
  let curr: unknown = target
  for (const key of dotPath.split(".")) {
    if (FORBIDDEN_KEYS.has(key)) return undefined
    if (curr === null || curr === undefined || typeof curr !== "object") {
      return undefined
    }
    if (!Object.prototype.hasOwnProperty.call(curr, key)) {
      return undefined
    }
    curr = (curr as Record<string, unknown>)[key]
  }
  return curr
}

function evaluateLiteral(lit: Literal): string | number | boolean {
  if (isStringLiteral(lit)) return lit.value
  if (isNumberLiteral(lit)) return lit.negative ? -lit.value : lit.value
  if (isBooleanLiteral(lit)) return lit.value === "true"
  return ""
}
