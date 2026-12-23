import { AstUtils, type ValidationAcceptor } from "langium"
import { collectMachineFacts, sortFactsTopologically } from "./facts-utils.js"
import {
  isCallOrPathValue,
  isConstructorPattern,
  isEventsSection,
  isInternalEventsSection,
  isLiteralPattern,
  isLiteralValue,
  isNullValue,
  isRecordPattern,
  isRuleArm,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  isWildcardPattern,
  type CallOrPathValue,
  type Machine,
  type RuleArm,
  type RuleExpr,
  type ValueExpr,
} from "./generated/ast.js"
import { collectPatternBindings, machineTypes } from "./module-symbols.js"
import { buildTypeRegistry } from "./rule-types.js"
import { compareRuleValues, evaluateLiteral } from "./rule-values.js"

// A missing path actually evaluates to undefined. Keep it distinct from values
// that depend on the context or the supplied payload.
const unknown = Symbol("unknown")
type Truth = boolean | typeof unknown
type Value = Truth | string | number | null | undefined | ReadonlySet<string>
type Read = (node: ValueExpr, locals?: Set<string>) => Value

function bindings(expr: RuleExpr | undefined, outer?: Set<string>) {
  const names = new Set(outer)
  if (isRuleCompareOrMatch(expr)) collectPatternBindings(expr.pattern, names)
  return names
}

function condition(expr: RuleExpr, value: Read, locals?: Set<string>): Truth {
  if (isRuleBinaryExpr(expr)) {
    const stop = expr.op === "or"
    const left = condition(expr.left, value, locals)
    if (left === stop) return stop
    const right = condition(expr.right, value, locals)
    return left === unknown && right !== stop ? unknown : right
  }
  if (isRuleUnaryNot(expr)) {
    const inner = condition(expr.operand, value, locals)
    return inner === unknown ? unknown : !inner
  }
  const left = value(expr.subject, locals)
  if (expr.pattern) {
    let matched: Truth = unknown
    if (isWildcardPattern(expr.pattern)) matched = true
    else if (left !== unknown && isLiteralPattern(expr.pattern))
      matched = left === (expr.pattern.value ? evaluateLiteral(expr.pattern.value) : null)
    else if (
      left !== unknown &&
      isConstructorPattern(expr.pattern) &&
      ["string", "boolean", "number"].includes(expr.pattern.name)
    )
      matched = typeof left === expr.pattern.name
    else if (
      typeof left === "object" &&
      left &&
      isRecordPattern(expr.pattern) &&
      expr.pattern.fields.some((f) => f.name !== "type" && !left.has(f.name))
    )
      matched = false
    else if (left === undefined) matched = false
    if (!expr.whereClause || matched === false) return matched
    const where = condition(expr.whereClause, value, bindings(expr, locals))
    return where === false ? false : matched === true ? where : unknown
  }
  if (left === unknown) return unknown
  if (!expr.right) return Boolean(left)
  const right = value(expr.right, locals)
  if (right === unknown) return unknown
  if (!expr.compOp || (left && typeof left === "object") || (right && typeof right === "object"))
    return unknown
  return compareRuleValues(expr.compOp, left, right)
}

export function checkMissingEventFields(machine: Machine, accept: ValidationAcceptor) {
  if (!machine.rulesets.length || AstUtils.getDocument(machine).parseResult.parserErrors.length)
    return
  const events = machine.sections.flatMap((s) =>
    isEventsSection(s) || isInternalEventsSection(s) ? s.events : [],
  )
  if (events.length < 2) return
  const fields = new Set(events.flatMap((event) => event.params.map((p) => p.name)))
  const { ordered, cycles } = sortFactsTopologically(collectMachineFacts(machine))
  if (cycles.length) return

  // A fact may copy a whole event, one field, or a constructor wrapping
  // copied fields. Share projection maps between aliases in dependency order.
  const registry = buildTypeRegistry(machine, machineTypes(machine))
  type Origin = string | Map<string, Origin>
  const copies = new Map<string, Origin>()
  function origin(node: ValueExpr, locals?: Set<string>): Origin | undefined {
    if (!isCallOrPathValue(node)) return
    if (node.isCall) {
      const projected = new Map<string, Origin>()
      const ctor = registry.constructors.get(node.path)
      node.args.forEach((arg, i) => {
        const field = ctor?.params[i]?.name
        const src = origin(arg, locals)
        if (field && src) projected.set(field, src)
      })
      return projected
    }
    const [root, ...tail] = node.path.split(".")
    if (locals?.has(root!)) return
    if (root === "event") return node.path
    if (root !== "facts") return
    let src: Origin | undefined = copies
    for (const key of tail) src = typeof src === "string" ? src + "." + key : src?.get(key)
    return src
  }
  for (const { name, expr } of ordered) {
    if (!isRuleCompareOrMatch(expr) || expr.compOp || expr.isMatch) continue
    const path = origin(expr.subject)
    if (path) copies.set(name, path)
  }

  const reads = new Map<CallOrPathValue, { arm: RuleArm; path: string; field: string }>()
  for (const node of registry.requiredPaths.keys()) {
    if (!isCallOrPathValue(node)) continue
    const arm = AstUtils.getContainerOfType(node, isRuleArm)!
    const path = origin(node, bindings(arm.condition))
    if (typeof path !== "string") continue
    const field = path.split(".")[1]
    if (field && fields.has(field)) reads.set(node, { arm, path, field })
  }
  if (!reads.size) return

  for (const event of events) {
    const declared = new Set(event.params.map((p) => p.name))
    const facts = new Map<string, Value>()
    function value(node: ValueExpr, locals?: Set<string>): Value {
      if (isLiteralValue(node)) return evaluateLiteral(node.value)
      if (isNullValue(node)) return null
      if (node.isCall) return unknown
      const path = origin(node, locals)
      if (path === "event") return declared
      if (path === "event.type") return event.name
      if (path === "event.type.length") return event.name.length
      const field = typeof path === "string" && path.split(".")[1]
      if (field && fields.has(field) && !declared.has(field)) return undefined
      if (!locals?.has("facts") && facts.has(node.path)) return facts.get(node.path)
      return unknown
    }

    for (const { name, expr } of ordered) {
      const direct = isRuleCompareOrMatch(expr) && !expr.compOp && !expr.isMatch
      facts.set("facts." + name, direct ? value(expr.subject) : condition(expr, value))
    }

    const matching = new Set<RuleArm>()
    for (const rule of machine.rulesets) {
      const first = !rule.strategy || rule.strategy === "first"
      let fallback: RuleArm | undefined
      let possible = false
      for (const arm of rule.arms) {
        if (!first && arm.wildcard) {
          fallback ??= arm
          continue
        }
        const hit = arm.condition ? condition(arm.condition, value) : true
        if (hit === false) continue
        // Any possible hit blocks a definite fallback. Aggregations can still
        // have other matching non-wildcard arms.
        possible = true
        if (hit === true) matching.add(arm)
        if (first) break
      }
      if (!possible && fallback) matching.add(fallback)
    }

    for (const [node, { arm, path, field }] of reads) {
      if (!matching.has(arm) || declared.has(field)) continue
      accept(
        "warning",
        `Event '${event.name}' lacks '${path}', required by this arm. Guard the read with an event.type check or provide a fallback value.`,
        { node, property: "path", code: "missing-event-field" },
      )
      // A single counterexample per read is sufficient.
      reads.delete(node)
    }
    if (!reads.size) return
  }
}
