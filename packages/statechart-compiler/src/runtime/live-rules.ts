import { liveErrorGuards, patternReads } from "./error-guards.js"
import { bindingName } from "../language/constructors.js"
import { buildTypeRegistry, type TypeRegistry } from "../language/rule-types.js"
import { machineTypes } from "../language/module-symbols.js"
import { normalizeDiagnostics } from "./diagnostics.js"
import { EmptyFileSystem, URI, type LangiumDocument } from "langium"
import { collectMachineFacts, sortFactsTopologically } from "../language/facts-utils.js"
import {
  isBooleanLiteral,
  isCallOrPathValue,
  isConstructorPattern,
  isLiteralPattern,
  isLiteralValue,
  isNamedPatternArg,
  isNullValue,
  isNumberLiteral,
  isRecordPattern,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  isStringLiteral,
  isWildcardPattern,
  type FactDecl,
  type Literal,
  type Machine,
  type Model,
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
  const uri = URI.parse(`memory:///live-rule-${++liveDocCounter}/source.sc`)
  const doc = shared.workspace.LangiumDocumentFactory.fromString<Model>(source, uri)
  shared.workspace.LangiumDocuments.addDocument(doc)

  try {
    await shared.workspace.DocumentBuilder.build([doc], { validation: true })

    return loadLiveDocument(doc, options)
  } finally {
    shared.workspace.LangiumDocuments.deleteDocument(uri)
  }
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

  const { machine, ruleset, strategy, matchedArms, value } = evaluation
  function scalar(item: unknown): string | boolean | number {
    if (
      typeof item === "string" ||
      typeof item === "boolean" ||
      (typeof item === "number" && Number.isFinite(item))
    )
      return item
    throw new TypeError(
      `Cannot export ${machine}.${ruleset}: expected a finite number, string, boolean or flat tagged value.`,
    )
  }
  function factArgs(result: unknown, tags?: string[]) {
    const args: (string | number | boolean)[] = [subject]
    if (
      result &&
      typeof result === "object" &&
      "_tag" in result &&
      typeof result._tag === "string"
    ) {
      args.push(result._tag)
      tags?.push(result._tag)
      for (const [key, item] of Object.entries(result)) {
        if (key !== "_tag" && key !== "_adt") args.push(scalar(item))
      }
    } else args.push(scalar(result))
    return args
  }

  for (const [factName, factVal] of Object.entries(evaluation.facts)) {
    // An absent event field produces no derived fact. Present payloads must be lossless.
    if (factVal === undefined) continue
    seeds.push({
      predicateName: `fact_${factName}`,
      args: factArgs(factVal),
      source: { kind: "base", origin: `statechart:${machine}.facts.${factName}` },
      meta: { timestamp },
    })
  }

  function emitResult(result: unknown, arm?: LiveRuleArmTrace) {
    const tags = arm ? [strategy, arm.ruleId] : [strategy, ...matchedArms.map((a) => a.ruleId)]
    seeds.push({
      predicateName: ruleset,
      args: factArgs(result, tags),
      source: { kind: "base", origin: `statechart:${machine}.${arm?.ruleId ?? ruleset}` },
      meta: { timestamp, tags },
    })
  }

  if (strategy === "collect") {
    if (!Array.isArray(value) || value.length !== matchedArms.length)
      throw new TypeError(`Invalid collect trace for ${ruleset}`)
    for (const [i, arm] of matchedArms.entries()) emitResult(value[i], arm)
  } else if (strategy === "first") {
    emitResult(value, matchedArms[0])
  } else {
    emitResult(value)
    for (const arm of matchedArms) {
      if (arm.wildcard) continue
      seeds.push({
        predicateName: "rule_contribution",
        args: [subject, ruleset, arm.ruleId, scalar(arm.result)],
        source: { kind: "base", origin: `statechart:${machine}.${arm.ruleId}` },
        meta: { timestamp, tags: [strategy, arm.ruleId] },
      })
    }
  }

  return Object.freeze(seeds)
}

interface LiveTypes extends TypeRegistry {
  readonly errors: ReturnType<typeof liveErrorGuards>
  readonly constants: ReadonlyMap<string, object>
}

function createImmutableRuleBundle(
  model: Model,
  machine: Machine,
  source: string,
  warnings: readonly LiveDiagnostic[],
  version: number,
  defaultMaxSteps: number,
): RuleBundle {
  const declarations = machineTypes(machine, model)
  const registry = buildTypeRegistry(machine, declarations)
  // Like generated constants, nullary variants have one identity per bundle.
  const constants = new Map<string, object>()
  for (const [path, ctor] of registry.constructors) {
    const tag = path.split(".")[1]
    if (tag && !ctor.params.length)
      constants.set(path, Object.freeze({ _adt: ctor.owner, _tag: tag }))
  }
  const types: LiveTypes = {
    ...registry,
    constants,
    errors: liveErrorGuards(machine, declarations),
  }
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

function evaluateFactExpr(
  fact: FactDecl,
  input: LiveEvalInput,
  facts: Record<string, unknown>,
  types: LiveTypes,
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
  types: LiveTypes,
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
  types: LiveTypes,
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
      if (cm.compOp === "==") return subj === rhs
      if (cm.compOp === "!=") return subj !== rhs
      const bothStr = typeof subj === "string" && typeof rhs === "string"
      const a = bothStr ? subj : Number(subj)
      const b = bothStr ? rhs : Number(rhs)
      switch (cm.compOp) {
        case ">=":
          return a >= b
        case "<=":
          return a <= b
        case ">":
          return a > b
        case "<":
          return a < b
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
  types: LiveTypes,
  budget: StepBudget,
  reads = patternReads(() => tick(budget)),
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
      if (!Object.hasOwn(rec, field.name)) {
        return false
      }
      const fieldVal = reads.read(rec, field.name)
      if (field.pattern) {
        if (!matchPattern(fieldVal, field.pattern, bindings, types, budget, reads)) {
          return false
        }
      } else {
        Object.defineProperty(bindings, field.name, {
          value: fieldVal,
          enumerable: true,
          configurable: true,
        })
      }
    }
    return true
  }
  if (isConstructorPattern(pattern)) {
    const binding = bindingName(pattern)
    if (binding) {
      Object.defineProperty(bindings, binding, { value, enumerable: true, configurable: true })
      return true
    }
    const [name, tag] = pattern.name.split(".")
    if (!name) return false
    if (["number", "string", "boolean"].includes(name)) return typeof value === name
    if (typeof value !== "object" || value === null) return false
    const rec = value as Record<string, unknown>
    if (
      reads.read(rec, "_tag") !== (tag ?? name) ||
      (tag ? reads.read(rec, "_adt") !== name : "_adt" in rec)
    )
      return false
    if (types.errors.get(pattern.name)?.(value, reads) === false) return false
    const params = types.constructors.get(pattern.name)?.params
    return pattern.args.every((arg, i) => {
      const key = isNamedPatternArg(arg) ? arg.fieldName : params?.[i]?.name
      return (
        !!key &&
        Object.hasOwn(rec, key) &&
        matchPattern(
          isWildcardPattern(arg.pattern) ? undefined : reads.read(rec, key),
          arg.pattern,
          bindings,
          types,
          budget,
          reads,
        )
      )
    })
  }
  return false
}

function evaluateValueExpr(
  expr: ValueExpr,
  input: LiveEvalInput,
  facts: Record<string, unknown>,
  locals: Record<string, unknown>,
  types: LiveTypes,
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
      const ctor = types.constructors.get(rawPath)
      if (ctor) {
        const tag = rawPath.split(".")[1]
        const obj: Record<string, unknown> = tag
          ? { _adt: ctor.owner, _tag: tag }
          : { _tag: ctor.owner }
        ctor.params.forEach((p, i) => {
          Object.defineProperty(obj, p.name, { value: argVals[i], enumerable: true })
        })
        return Object.freeze(obj)
      }
      throw new Error(`Unsupported function call '${rawPath}' in safe browser rule runtime.`)
    }

    const [root = "", ...fields] = rawPath.split(".")
    let value: unknown
    if (Object.hasOwn(locals, root)) value = readPath(locals[root], fields)
    else if (root === "ctx" || root === "context") value = readPath(input.context, fields)
    else if (root === "event") value = readPath(input.event, fields)
    else if (root === "facts") value = readPath(facts, fields)
    else if (fields.length === 1) value = types.constants.get(rawPath)
    if (value === undefined) {
      const message = types.requiredPaths.get(expr)
      if (message) throw new TypeError(message)
    }
    return value
  }
  return undefined
}

function readPath(target: unknown, fields: readonly string[]): unknown {
  let curr: unknown = target
  for (const key of fields) {
    if (FORBIDDEN_KEYS.has(key)) return undefined
    if (typeof curr === "string" && key === "length") {
      curr = curr.length
      continue
    }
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
