import { declaration, signature, typeIR } from "../ir/lower.js"
import { inputShapes, ruleInputPlan } from "../ir/error-guards.js"
import { $optionFrame, $readOption } from "./rule-option.js"
import { covers, dispatchKeys, domainKeys, domainNames } from "../language/event-domains.js"
import { $dispatch, $failedReport } from "./rule-dispatch.js"
import { $scalarEvent } from "./rule-scalar.js"
import { $payloadReader } from "./rule-payload.js"
import { $readArguments } from "./rule-arguments.js"
import { compareRuleValues, evaluateLiteral, protectedRuleKeys } from "../language/rule-values.js"
import {
  arithmetic,
  finiteNumber,
  groupValue,
  normalizeNumber,
  numericLocation,
  unwrapRule,
} from "../language/numeric.js"
import { bindingName, patternName } from "../language/constructors.js"
import { buildTypeRegistry, type TypeRegistry } from "../language/rule-types.js"
import { machineTypes } from "../language/module-symbols.js"
import { collectMachineFacts, sortFactsTopologically } from "../language/facts-utils.js"
import {
  isArithmetic,
  isEventsSection,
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
  type GuardDecl,
  type ActionCall,
  type FinalState,
  type Invoke,
  type Machine,
  type Model,
  type Pattern,
  type PredicateDecl,
  type RuleArm,
  type RuleCompareOrMatch,
  type RuleExpr,
  type RulesetDecl,
  type ValueExpr,
} from "../language/generated/ast.js"
import { compileMachineToMermaid } from "../language/mermaid.js"
import { liveErrorGuards, patternReads } from "./error-guards.js"
import type {
  LiveDiagnostic,
  LiveEvalInput,
  LiveRuleArmTrace,
  LiveRuleEvaluation,
  RuleBundle,
} from "./live-types.js"

export class RuleStepLimitError extends Error {
  constructor(readonly maxSteps: number) {
    super(`Rule evaluation exceeded maximum step budget (${maxSteps}).`)
    this.name = "RuleStepLimitError"
  }
}

interface StepBudget {
  count: number
  readonly maxSteps: number
  readonly onLimit?: (used: number, error: RuleStepLimitError) => never
}

function tick(budget: StepBudget): void {
  if (++budget.count > budget.maxSteps) {
    const error = new RuleStepLimitError(budget.maxSteps)
    budget.onLimit?.(budget.count, error)
    throw error
  }
}

interface LiveTypes extends TypeRegistry {
  readonly predicates: ReadonlyMap<string, PredicateDecl>
  readonly errors: ReturnType<typeof liveErrorGuards>
  readonly constants: ReadonlyMap<string, Record<string, unknown>>
}

export interface EvaluationScope {
  readonly argument?: unknown
  readonly input: LiveEvalInput & { original?: (value: unknown) => unknown }
  readonly facts: Readonly<Record<string, unknown>>
  readonly locals: Readonly<Record<string, unknown>>
  readonly types: LiveTypes
  readonly budget: StepBudget
  readonly ruleId?: string
  readonly owner: RuleArm | FactDecl | PredicateDecl | GuardDecl | Machine | FinalState
}

// A simulation and its rules must share nullary constructor identities.
export function liveBindings(
  model: Model,
  machine: Machine,
  typedCalls?: readonly (ActionCall | Invoke)[],
) {
  const declarations = machineTypes(machine, model)
  const registry = buildTypeRegistry(machine, declarations, typedCalls)
  // Like generated constants, nullary variants have one identity per bundle.
  const constants = new Map<string, Record<string, unknown>>()
  for (const [path, ctor] of registry.constructors) {
    const tag = path.split(".")[1]
    if (tag && !ctor.params.length)
      constants.set(path, Object.freeze({ _adt: ctor.owner, _tag: tag }))
  }
  const types: LiveTypes = {
    ...registry,
    predicates: new Map(machine.predicates.map((p) => [p.name, p])),
    constants,
    errors: liveErrorGuards(machine, declarations),
  }
  return { types, declarations }
}

export function createImmutableRuleBundle(
  model: Model,
  machine: Machine,
  source: string,
  warnings: readonly LiveDiagnostic[],
  version: number,
  defaultMaxSteps: number,
  bindings = liveBindings(model, machine),
): RuleBundle {
  const { types, declarations } = bindings
  const { constants } = types
  const factSort = sortFactsTopologically(collectMachineFacts(machine))
  if (factSort.cycles.length > 0) {
    throw new Error(
      `Cyclic dependency detected in facts for machine '${machine.name}': ${factSort.cycles.map((c) => c.join(" -> ")).join("; ")}`,
    )
  }
  const orderedFacts = factSort.ordered
  const publicEvents = machine.sections.flatMap((s) =>
    isEventsSection(s) ? s.events.map(signature) : [],
  )
  const tags = publicEvents.map((e) => e.name)
  const publicFacts = orderedFacts.filter(
    (f) =>
      !f.$container.domain || domainNames(f.$container.domain)?.some((tag) => tags.includes(tag)),
  )
  const onDemand = new Set(publicFacts.flatMap((f) => domainKeys(f.$container.domain) ?? []))
  const domains: [string, readonly string[] | null][] = []
  const rulesetMap = new Map<string, RulesetDecl>()
  const factDomains = new Map(orderedFacts.map((f) => [f.name, domainKeys(f.$container.domain)]))
  const visible = (domain?: readonly string[]) =>
    publicFacts.filter((f) => covers(factDomains.get(f.name), domain))
  const selections = new Map<string, ReadonlySet<FactDecl>>()
  for (const rs of machine.rulesets) {
    const domain = domainNames(rs.domain)
    const allowed = domain?.filter((tag) => tags.includes(tag))
    if (allowed && !allowed.length) continue
    domains.push([rs.name, dispatchKeys(allowed, !!rs.domain?.wrapper) ?? null])
    rulesetMap.set(rs.name, rs)
    selections.set(rs.name, new Set(visible(domainKeys(rs.domain))))
  }
  const contracts = [
    ...publicFacts.map((f) => f.$container.domain),
    ...Array.from(rulesetMap.values(), (r) => r.domain),
  ]
  const optional = contracts.some((domain) => domain?.wrapper)
  const events = publicEvents.filter((e) =>
    contracts.some((domain) => domainNames(domain)?.includes(e.name)),
  )
  const parameters = [...rulesetMap.values()].flatMap(({ name, parameter }) =>
    parameter ? [{ name, type: typeIR(parameter.type) }] : [],
  )
  const { flat, unions } = ruleInputPlan(
    events,
    parameters,
    contracts.flatMap((domain) => (domain?.wrapper ? [domainNames(domain)!] : [])),
  )
  const shapes = flat
    ? undefined
    : inputShapes(declarations.filter((d) => d.$container !== machine).map(declaration), {
        name: machine.name,
        types: machine.typeDecls.map(declaration),
        events,
        parameters,
      })
  const mermaid = compileMachineToMermaid(machine)
  const factNames = Object.freeze(publicFacts.map((f) => f.name))
  const rulesetNames = Object.freeze([...rulesetMap.keys()])
  const frozenWarnings = Object.freeze([...warnings])

  function prepareEvaluation(
    raw: LiveEvalInput,
    maxSteps: number,
    single?: string,
    onlyFacts = false,
  ) {
    const { context, event, option, key, tag, active, skipped, consumer } = $dispatch(
      raw,
      tags,
      onlyFacts ? [] : domains,
      single,
      optional ? $readOption : undefined,
    )
    const expected = domains.find(([name]) => name === consumer)?.[1] ?? tags
    const reader = shapes && $payloadReader(shapes, event, tag, option, key)
    const snapshot =
      tag && event && (consumer || (onlyFacts && key && onDemand.has(key)))
        ? flat
          ? $scalarEvent(event, tag, flat.events, consumer ?? null, expected, key)
          : reader!.readEvent(consumer ?? null, expected, unions)
        : undefined
    const wrapped =
      option &&
      $optionFrame(option, event, snapshot, constants.get("Option.None")!, reader?.original)
    const selected = wrapped ? wrapped.option : snapshot
    const original = wrapped?.original ?? reader?.original
    const input: EvaluationScope["input"] = {
      context,
      ...(original && { original }),
      ...(selected && { event: selected as Record<string, unknown> }),
    }
    const args = parameters.length
      ? $readArguments(
          raw,
          single,
          active,
          domains,
          key,
          flat?.args ?? shapes!,
          reader ?? { event, option, snapshot },
        )
      : undefined
    // Account shared work once per *visible* view. Two disjoint projections
    // must not consume one another's step budgets in a batch.
    const views = onlyFacts
      ? new Map([["", new Set(visible(key ? [key] : undefined))]])
      : new Map(active.map((name) => [name, selections.get(name)!]))
    const costs = new Map<string, number>()
    const facts: Record<string, unknown> = {}
    const scope = { input, facts, locals: {}, types }
    for (const fact of orderedFacts) {
      const consumers = [...views].filter(([, view]) => view.has(fact))
      if (!consumers.length) continue
      const start = Math.max(...consumers.map(([key]) => costs.get(key) ?? 0))
      const budget: StepBudget = { count: start, maxSteps }
      const value = evaluateFactExpr(fact, { ...scope, budget, owner: fact })
      Object.defineProperty(facts, fact.name, { value, enumerable: true })
      for (const [key] of consumers) costs.set(key, (costs.get(key) ?? 0) + budget.count - start)
    }
    Object.freeze(facts)
    const size = Object.keys(facts).length
    function view(name: string) {
      const keys = views.get(name)!
      const projected =
        keys.size === size
          ? facts
          : Object.freeze(Object.fromEntries(Array.from(keys, (f) => [f.name, facts[f.name]])))
      return {
        input,
        types,
        argument: args?.[name],
        facts: projected,
        budget: { count: costs.get(name) ?? 0, maxSteps },
      }
    }
    return { view, facts, active, skipped: Object.freeze(skipped) }
  }

  function evaluateRuleset<T = unknown>(
    name: string,
    input: LiveEvalInput,
    maxSteps = defaultMaxSteps,
  ) {
    const snapshot = prepareEvaluation(input, maxSteps, name)
    return evaluateWithFacts<T>(rulesetMap.get(name)!, snapshot.view(name))
  }

  function report(input: LiveEvalInput, maxSteps = defaultMaxSteps, single?: string) {
    try {
      const snapshot = prepareEvaluation(input, maxSteps, single)
      const results = Object.fromEntries(
        snapshot.active.map((name) => [
          name,
          evaluateWithFacts(rulesetMap.get(name)!, snapshot.view(name)),
        ]),
      )
      return Object.freeze({
        ok: true as const,
        results: Object.freeze(results),
        facts: snapshot.facts,
        skipped: snapshot.skipped,
      })
    } catch (error) {
      return Object.freeze($failedReport(error))
    }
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
      return prepareEvaluation(input, maxSteps, undefined, true).facts
    },
    evaluateRuleset,
    reportRuleset(name: string, input: LiveEvalInput, maxSteps?: number) {
      return report(input, maxSteps, name)
    },
    evaluateAll(input: LiveEvalInput, maxSteps?: number) {
      return report(input, maxSteps)
    },
  })
}

// Event dispatch and host bindings differ between a standalone rule and a
// transition. Once their input views are ready the evaluator is identical.
export function evaluateWithFacts<T = unknown>(
  ruleset: RulesetDecl,
  snapshot: Pick<EvaluationScope, "input" | "types" | "argument" | "facts" | "budget">,
): LiveRuleEvaluation<T> {
  const { input, facts, types } = snapshot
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
      argument: snapshot.argument,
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
    machine: ruleset.$container.name,
    ruleset: ruleset.name,
    strategy,
    value: value as T,
    facts,
    matchedArms: Object.freeze(matchedArms),
    steps: budget.count,
  })
}

// Validate only scalar values that the DSL publishes. Do not enumerate
// arbitrary host objects, whose nested properties may be lazy or cyclic.
export function checkedScalar(value: unknown, scope: EvaluationScope): unknown {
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

export function evaluateFactExpr(fact: FactDecl, scope: EvaluationScope): unknown {
  tick(scope.budget)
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
  if (arm.eventPattern) return matchRulePattern(arm, scope)
  if (arm.wildcard) return scope
  if (!arm.condition) return undefined

  // Only a top-level match, including one wrapped in parentheses, exports its bindings.
  const condition = unwrapRule(arm.condition)
  if (isRuleCompareOrMatch(condition) && condition.isMatch)
    return matchRulePattern(condition, scope)
  return evaluateRuleExpr(condition, scope) ? scope : undefined
}

function matchRulePattern(
  expr: RuleCompareOrMatch | RuleArm,
  scope: EvaluationScope,
): EvaluationScope | undefined {
  const subject = isRuleCompareOrMatch(expr)
    ? evaluateValueExpr(expr.subject, scope)
    : scope.input.event
  const pattern = isRuleCompareOrMatch(expr) ? expr.pattern : expr.eventPattern
  const locals = { ...scope.locals }
  if (!pattern || !matchPattern(subject, pattern, locals, scope.types, scope.budget))
    return undefined
  const matched = { ...scope, locals }
  if (expr.whereClause && !evaluateRuleExpr(expr.whereClause, matched)) return undefined
  return matched
}

export function evaluateRuleExpr(condition: RuleExpr, scope: EvaluationScope): boolean {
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
  if (expr.compOp && expr.right) {
    const other = evaluateValueExpr(expr.right, scope)
    const original = scope.input.original
    if (original && (expr.compOp === "==" || expr.compOp === "!="))
      return compareRuleValues(expr.compOp, original(subject), original(other))
    return compareRuleValues(expr.compOp, subject, other)
  }
  if (scope.owner.$type === "PredicateDecl" && typeof subject !== "boolean")
    throw new TypeError(`Expected a boolean in predicate '${scope.owner.name}'.`)
  if (scope.owner.$type === "GuardDecl" && typeof subject !== "boolean")
    throw new TypeError(`Expected a boolean in guard default '${scope.owner.name}'.`)
  return Boolean(subject)
}

export function matchPattern(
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
    const path = patternName(pattern)
    const [name, tag] = path.split(".")
    if (!name) return false
    if (["number", "string", "boolean"].includes(name)) return typeof value === name
    if (typeof value !== "object" || value === null) return false
    const rec = value as Record<string, unknown>
    if (
      reads.read(rec, "_tag") !== (tag ?? name) ||
      (tag ? reads.read(rec, "_adt") !== name : "_adt" in rec)
    )
      return false
    if (types.errors.get(path)?.(value, reads) === false) return false
    const params = types.constructors.get(path)?.params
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

// Call by value. Keep the budget and rule identity, never caller bindings.
export function evaluatePredicate(
  predicate: PredicateDecl,
  args: unknown[],
  scope: EvaluationScope,
) {
  const locals = Object.fromEntries(predicate.params.map((p, i) => [p.name, args[i]]))
  return evaluateRuleExpr(predicate.body, { ...scope, locals, owner: predicate })
}

export function evaluateValueExpr(expr: ValueExpr, scope: EvaluationScope): unknown {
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
      const predicate = types.predicates.get(rawPath)
      if (predicate) return evaluatePredicate(predicate, argVals, scope)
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
    // Control expressions may read declared protocol keys. Rule paths
    // retain the language's stricter protected-key restriction.
    const control = scope.owner.$type === "Machine" || scope.owner.$type === "FinalState"
    if (!control && fields.some((key) => protectedRuleKeys.has(key))) return undefined
    let value: unknown
    if (Object.hasOwn(locals, root)) value = readPath(locals[root], fields)
    else if (scope.owner.$type === "PredicateDecl") value = types.constants.get(rawPath)
    else if (scope.owner.$type === "RuleArm" && scope.owner.$container.parameter?.name === root)
      value = readPath(scope.argument, fields)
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

export function readPath(target: unknown, fields: readonly string[]): unknown {
  let curr: unknown = target
  for (const key of fields) {
    if (typeof curr === "string" && key === "length") {
      curr = curr.length
      continue
    }
    if (curr === null || typeof curr !== "object" || !Object.hasOwn(curr, key)) return undefined
    curr = Reflect.get(curr, key)
  }
  return curr
}
