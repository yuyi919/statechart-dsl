import { compareRuleValues, evaluateLiteral, protectedRuleKeys } from "../language/rule-values.js"
import {
  arithmetic,
  finiteNumber,
  groupValue,
  normalizeNumber,
  numericLocation,
  unwrapRule,
} from "../language/numeric.js"
import { bindingName } from "../language/constructors.js"
import { buildTypeRegistry, type TypeRegistry } from "../language/rule-types.js"
import { machineTypes } from "../language/module-symbols.js"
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

function tick(budget: StepBudget): void {
  budget.count += 1
  if (budget.count > budget.maxSteps) {
    throw new RuleStepLimitError(budget.maxSteps)
  }
}

interface LiveTypes extends TypeRegistry {
  readonly predicates: ReadonlyMap<string, PredicateDecl>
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
  readonly owner: RuleArm | FactDecl | PredicateDecl
}

export function createImmutableRuleBundle(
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
    predicates: new Map(machine.predicates.map((p) => [p.name, p])),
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
  if (scope.owner.$type === "PredicateDecl" && typeof subject !== "boolean")
    throw new TypeError(`Expected a boolean in predicate '${scope.owner.name}'.`)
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
      const predicate = types.predicates.get(rawPath)
      if (predicate) {
        // Call by value. Keep the budget and rule identity, never caller bindings.
        const locals = Object.fromEntries(predicate.params.map((p, i) => [p.name, argVals[i]]))
        return evaluateRuleExpr(predicate.body, { ...scope, locals, owner: predicate })
      }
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
    else if (scope.owner.$type === "PredicateDecl") value = types.constants.get(rawPath)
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
