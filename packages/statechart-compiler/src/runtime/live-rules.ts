import { compareRuleValues, evaluateLiteral, protectedRuleKeys } from "../language/rule-values.js"
import {
  arithmetic,
  finiteNumber,
  groupValue,
  normalizeNumber,
  numericLocation,
  unwrapRule,
} from "../language/numeric.js"
import { liveErrorGuards, patternReads } from "./error-guards.js"
import { bindingName } from "../language/constructors.js"
import { buildTypeRegistry, type TypeRegistry } from "../language/rule-types.js"
import { machineTypes } from "../language/module-symbols.js"
import { normalizeDiagnostics } from "./diagnostics.js"
import { EmptyFileSystem, URI, type LangiumDocument } from "langium"
import { collectMachineFacts, sortFactsTopologically } from "../language/facts-utils.js"
import {
  isArithmetic,
  isCallOrPathValue,
  isConstructorPattern,
  isGroup,
  isLiteralPattern,
  isLiteralValue,
  isNamedPatternArg,
  isNegated,
  isNullValue,
  isRecordPattern,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  isWildcardPattern,
  type FactDecl,
  type Machine,
  type Model,
  type Pattern,
  type RuleArm,
  type RuleCompareOrMatch,
  type RuleExpr,
  type RulesetDecl,
  type RuleStrategy,
  type ValueExpr,
} from "../language/generated/ast.js"
import { compileMachineToMermaid } from "../language/mermaid.js"
import { createStatechartServices, type StatechartServices } from "../language/statechart-module.js"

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

interface EvaluationScope {
  readonly input: LiveEvalInput
  readonly facts: Readonly<Record<string, unknown>>
  readonly locals: Readonly<Record<string, unknown>>
  readonly types: LiveTypes
  readonly budget: StepBudget
  readonly ruleId?: string
  readonly owner: RuleArm | FactDecl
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

  const prepareEvaluation = (input: LiveEvalInput, maxSteps: number) => {
    const budget: StepBudget = { count: 0, maxSteps }
    const facts: Record<string, unknown> = {}
    const scope = { input, facts, locals: {}, types, budget }
    for (const fact of orderedFacts) {
      tick(budget)
      facts[fact.name] = evaluateFactExpr(fact, { ...scope, owner: fact })
    }
    return { input, facts: Object.freeze(facts), budget }
  }

  const evaluateWithFacts = <T = unknown>(
    ruleset: RulesetDecl,
    snapshot: ReturnType<typeof prepareEvaluation>,
  ): LiveRuleEvaluation<T> => {
    const { input, facts } = snapshot
    // Each rule starts with the cost of the shared facts, independent of earlier rules.
    const budget = { ...snapshot.budget }
    const strategy = ruleset.strategy ?? "first"

    const matchedArms: LiveRuleArmTrace[] = []
    let aggregate = 0
    let fallbackIndex: number | undefined

    function evaluateArm(arm: RuleArm, armIndex: number) {
      const ruleId = `${ruleset.name}#${armIndex}`
      const scope = matchRuleArm(arm, {
        input,
        facts,
        types,
        budget,
        ruleId,
        owner: arm,
        locals: {},
      })
      if (!scope) return
      let result = evaluateRuleResult(arm, scope)
      // Check each contribution before evaluating another condition or exposing a trace.
      if (strategy === "sum" || strategy === "max") {
        const location = numericLocation(arm, ruleId)
        const value = finiteNumber(result, location)
        result = value
        if (strategy === "sum") aggregate = finiteNumber(aggregate + value, location)
        else if (matchedArms.length === 0 || value > aggregate) aggregate = value
      } else if (typeof result === "number" && strategy !== "count") {
        result = finiteNumber(result, numericLocation(arm, ruleId))
      }
      matchedArms.push(
        Object.freeze({
          armIndex,
          ruleId,
          wildcard: arm.wildcard,
          bindings: traceBindings(scope),
          result,
          sourceLine: (arm.$cstNode?.range.start.line ?? 0) + 1,
        }),
      )
    }

    for (let i = 0; i < ruleset.arms.length; i++) {
      tick(budget)
      const arm = ruleset.arms[i]!
      if (arm.wildcard && strategy !== "first") {
        fallbackIndex ??= i
        continue
      }
      evaluateArm(arm, i)
      if (strategy === "first" && matchedArms.length) break
    }

    if (matchedArms.length === 0 && fallbackIndex !== undefined) {
      tick(budget)
      evaluateArm(ruleset.arms[fallbackIndex]!, fallbackIndex)
    }

    let value: unknown
    if (strategy === "first") {
      if (!matchedArms.length) throw new Error(`Non-exhaustive ruleset: ${ruleset.name}`)
      value = matchedArms[0]!.result
    } else if (strategy === "collect") {
      value = matchedArms.map((m) => m.result)
    } else if (strategy === "count") {
      value = matchedArms.length
    } else {
      value = aggregate
    }

    return Object.freeze({
      machine: machine.name,
      ruleset: ruleset.name,
      strategy,
      value: value as T,
      facts,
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
      return prepareEvaluation(input, maxSteps).facts
    },
    evaluateRuleset<T = unknown>(
      rulesetName: string,
      input: LiveEvalInput,
      maxSteps = defaultMaxSteps,
    ) {
      const ruleset = rulesetMap.get(rulesetName)
      if (!ruleset) {
        throw new Error(`Unknown ruleset '${rulesetName}' in machine '${machine.name}'.`)
      }
      return evaluateWithFacts<T>(ruleset, prepareEvaluation(input, maxSteps))
    },
    evaluateAll(input: LiveEvalInput, maxSteps = defaultMaxSteps) {
      const out: Record<string, LiveRuleEvaluation> = {}
      if (rulesetMap.size) {
        const snapshot = prepareEvaluation(input, maxSteps)
        for (const [name, ruleset] of rulesetMap) {
          out[name] = evaluateWithFacts(ruleset, snapshot)
        }
      }
      return Object.freeze(out)
    },
  })
}

// Validate only scalar values that the DSL publishes. Do not enumerate
// arbitrary host objects, whose nested properties may be lazy or cyclic.
function checkedScalar(value: unknown, scope: EvaluationScope): unknown {
  return typeof value === "number"
    ? finiteNumber(value, numericLocation(scope.owner, scope.ruleId))
    : value
}

function traceBindings(scope: EvaluationScope) {
  const entries = Object.entries(scope.locals)
  if (!entries.length) return Object.freeze(scope.locals)
  return Object.freeze(
    Object.fromEntries(entries.map(([name, value]) => [name, checkedScalar(value, scope)])),
  )
}

function evaluateFactExpr(fact: FactDecl, scope: EvaluationScope): unknown {
  const expr = unwrapRule(fact.expr)
  if (isRuleCompareOrMatch(expr) && !expr.isMatch && !expr.compOp) {
    const value = evaluateValueExpr(expr.subject, scope)
    return checkedScalar(value, scope)
  }
  return evaluateRuleExpr(expr, scope)
}

function evaluateRuleResult(arm: RuleArm, scope: EvaluationScope): unknown {
  if (arm.$container.strategy === "count") {
    // Charge exactly the same step as the literal in a sum arm ending in => 1.
    tick(scope.budget)
    return 1
  }
  if (!arm.result) throw new Error(`Missing result in ruleset '${arm.$container.name}'.`)
  return evaluateValueExpr(arm.result, scope)
}

function matchRuleArm(arm: RuleArm, scope: EvaluationScope): EvaluationScope | undefined {
  if (arm.wildcard) return scope
  if (!arm.condition) return undefined

  // Only a top-level match, including one wrapped in parentheses, exports its bindings.
  const condition = unwrapRule(arm.condition)
  if (isRuleCompareOrMatch(condition) && condition.isMatch)
    return matchRulePattern(condition, scope)
  return evaluateRuleExpr(condition, scope) ? scope : undefined
}

function matchRulePattern(
  expr: RuleCompareOrMatch,
  scope: EvaluationScope,
): EvaluationScope | undefined {
  const subject = evaluateValueExpr(expr.subject, scope)
  const locals = { ...scope.locals }
  if (!expr.pattern || !matchPattern(subject, expr.pattern, locals, scope.types, scope.budget))
    return undefined
  const matched = { ...scope, locals }
  if (expr.whereClause && !evaluateRuleExpr(expr.whereClause, matched)) return undefined
  return matched
}

function evaluateRuleExpr(condition: RuleExpr, scope: EvaluationScope): boolean {
  tick(scope.budget)
  const expr = unwrapRule(condition)
  if (isRuleBinaryExpr(expr)) {
    const left = evaluateRuleExpr(expr.left, scope)
    return expr.op === "and"
      ? left && evaluateRuleExpr(expr.right, scope)
      : left || evaluateRuleExpr(expr.right, scope)
  }
  if (isRuleUnaryNot(expr)) return !evaluateRuleExpr(expr.operand, scope)
  if (expr.isMatch) return matchRulePattern(expr, scope) !== undefined
  const subject = evaluateValueExpr(expr.subject, scope)
  if (expr.compOp && expr.right)
    return compareRuleValues(expr.compOp, subject, evaluateValueExpr(expr.right, scope))
  return Boolean(subject)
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

function evaluateValueExpr(expr: ValueExpr, scope: EvaluationScope): unknown {
  const { input, facts, locals, types, budget, ruleId } = scope
  tick(budget)
  if (isArithmetic(expr)) {
    const location = numericLocation(expr, ruleId)
    const left = finiteNumber(evaluateValueExpr(expr.left, scope), location)
    return arithmetic(expr.op, left, evaluateValueExpr(expr.right, scope), location)
  }
  if (isNegated(expr)) {
    const operand = finiteNumber(
      evaluateValueExpr(expr.operand, scope),
      numericLocation(expr, ruleId),
    )
    return normalizeNumber(-operand)
  }
  if (isGroup(expr)) {
    const value = groupValue(expr)
    if (!value) throw new TypeError(`Expected a value at ${numericLocation(expr, ruleId)}`)
    const result = evaluateValueExpr(value, scope)
    return isCallOrPathValue(value) && !value.isCall
      ? finiteNumber(result, numericLocation(expr, ruleId))
      : result
  }
  if (isLiteralValue(expr)) {
    return evaluateLiteral(expr.value)
  }
  if (isNullValue(expr)) {
    return null
  }
  if (isCallOrPathValue(expr)) {
    const rawPath = expr.path
    if (expr.isCall) {
      const argVals = expr.args.map((a) => checkedScalar(evaluateValueExpr(a, scope), scope))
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
    if (protectedRuleKeys.has(key)) return undefined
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
