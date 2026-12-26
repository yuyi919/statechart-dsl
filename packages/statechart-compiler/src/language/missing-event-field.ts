import { eventReferences } from "./event-references.js"
import { applyOperator, groupValue, unwrapRule } from "./numeric.js"
import { AstUtils, type ValidationAcceptor } from "langium"
import type { FactTypes } from "./fact-types.js"
import type { MachineAnalysis } from "./machine-analysis.js"
import {
  isGroup,
  isArithmetic,
  isNegated,
  isConstructorPattern,
  isDirectTransitionBody,
  isFactDecl,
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
  type EventDecl,
  type FactDecl,
  type RulesetGuard,
  type RuleArm,
  type RuleExpr,
  type ValueExpr,
} from "./generated/ast.js"
import { collectPatternBindings } from "./module-symbols.js"
import { compareRuleValues, evaluateLiteral } from "./rule-values.js"

// A missing path actually evaluates to undefined. Keep it distinct from values
// that depend on the context or the supplied payload.
const unknown = Symbol("unknown")
// Timers, completions and invocations have a non-empty xstate.* type.
// Keep its exact spelling and length unknown without losing those facts.
const lifecycleType = Symbol("lifecycleType")
const lifecycleLength = Symbol("lifecycleLength")
type Truth = boolean | typeof unknown
type Value =
  | Truth
  | typeof lifecycleType
  | typeof lifecycleLength
  | string
  | number
  | null
  | undefined
  | ReadonlySet<string>
type Read = (node: ValueExpr, locals?: Set<string>, definite?: boolean) => Value

function compare(op: string, left: Value, right: Value): Truth {
  if (left === unknown || right === unknown) return unknown
  if ((left && typeof left === "object") || (right && typeof right === "object")) return unknown
  if (typeof left !== "symbol" && typeof right !== "symbol")
    return compareRuleValues(op, left, right)
  // These symbols refer to the same event, even through aliases in facts.
  if (left === right) return compareRuleValues(op, 1, 1)
  if (left === lifecycleType || right === lifecycleType) {
    if (op !== "==" && op !== "!=") return unknown
    const other = left === lifecycleType ? right : left
    if (typeof other === "string" && other.startsWith("xstate.")) return unknown
    return op === "!="
  }
  // Any positive length gives the same comparison against zero or less.
  const other = left === lifecycleLength ? right : left
  if (typeof other !== "number" || other > 0) return unknown
  return compareRuleValues(
    op,
    left === lifecycleLength ? 1 : left,
    right === lifecycleLength ? 1 : right,
  )
}

function bindings(expr: RuleExpr | undefined, outer?: Set<string>) {
  const names = new Set(outer)
  if (expr) expr = unwrapRule(expr)
  if (isRuleCompareOrMatch(expr)) collectPatternBindings(expr.pattern, names)
  return names
}

// The same constructor in a selected arm result keeps its lazy contract.
function eagerOwner(node: CallOrPathValue) {
  const owner = AstUtils.getContainerOfType(
    node,
    (n): n is FactDecl | RuleArm => isFactDecl(n) || isRuleArm(n),
  )
  if (
    isFactDecl(owner) ||
    (owner && AstUtils.hasContainerOfType(node, (n) => n === owner.condition))
  )
    return owner
}

// Unknown branches may run a constructor. Only definite reads can also
// prove that an arithmetic operand or selected result will be missing.
function condition(expr: RuleExpr, value: Read, locals?: Set<string>, definite = true): Truth {
  expr = unwrapRule(expr)
  if (isRuleBinaryExpr(expr)) {
    const stop = expr.op === "or"
    const left = condition(expr.left, value, locals, definite)
    if (left === stop) return stop
    const right = condition(expr.right, value, locals, definite && left !== unknown)
    return left === unknown && right !== stop ? unknown : right
  }
  if (isRuleUnaryNot(expr)) {
    const inner = condition(expr.operand, value, locals, definite)
    return inner === unknown ? unknown : !inner
  }
  const left = value(expr.subject, locals, definite)
  if (expr.pattern) {
    let matched: Truth = unknown
    if (isWildcardPattern(expr.pattern)) matched = true
    else if (isLiteralPattern(expr.pattern))
      matched = compare("==", left, expr.pattern.value ? evaluateLiteral(expr.pattern.value) : null)
    else if (
      left !== unknown &&
      isConstructorPattern(expr.pattern) &&
      ["string", "boolean", "number"].includes(expr.pattern.name)
    )
      matched =
        (left === lifecycleType ? "string" : left === lifecycleLength ? "number" : typeof left) ===
        expr.pattern.name
    else if (typeof left === "object" && left && isRecordPattern(expr.pattern)) {
      if (
        left.has("_tag") ||
        expr.pattern.fields.some((f) => f.name !== "type" && !left.has(f.name))
      )
        matched = false
      else if (!expr.pattern.fields.length) matched = true
    } else if (left === undefined) matched = false
    if (!expr.whereClause || matched === false) return matched
    const where = condition(
      expr.whereClause,
      value,
      bindings(expr, locals),
      definite && matched === true,
    )
    return where === false ? false : matched === true ? where : unknown
  }
  if (!expr.right) return left === unknown ? unknown : Boolean(left)
  return expr.compOp ? compare(expr.compOp, left, value(expr.right, locals, definite)) : unknown
}

export function checkMissingEventFields(
  machine: Machine,
  inputs: FactTypes,
  accept: ValidationAcceptor,
  analysis: MachineAnalysis,
) {
  const {
    events,
    registry,
    inferred,
    sorted: { ordered, cycles },
  } = inputs
  if (cycles.length || (!machine.rulesets.length && !ordered.length)) return
  if (!registry.expectedPaths.size && !analysis.numeric.size) return
  const fields = new Set(events.flatMap((event) => event.params.map((p) => p.name)))
  if (!fields.size) return
  // Evaluate each trigger shape once, preserving the existing declaration
  // warning for ordinary rules independently of any guard references.
  const triggers = new Map<EventDecl | "lifecycle", RulesetGuard[]>()
  if (events.length > 1) for (const event of events) triggers.set(event, [])
  for (const node of analysis.guards) {
    const edge = AstUtils.getContainerOfType(node, isDirectTransitionBody)
    const events = edge
      ? eventReferences(edge.$container).map((ref) => ref.ref)
      : ["lifecycle" as const]
    for (const trigger of events) {
      if (!trigger) continue
      const guards = triggers.get(trigger) ?? []
      guards.push(node)
      triggers.set(trigger, guards)
    }
  }
  const choices = [...inputs.triggers]
    .filter(
      ([node, inputs]) =>
        inputs.has("lifecycle") && machine.rulesets.some((r) => r.name === node.selector),
    )
    .map(([node]) => node)
  if (choices.length && !triggers.has("lifecycle")) triggers.set("lifecycle", [])
  if (!triggers.size) return
  const origin = inputs.checkedOrigins()

  function missingNested(event: EventDecl, path: string) {
    const present = inputs.declarations(path)
    return present.size > 0 && !present.has(event)
  }

  const warned = new Set<CallOrPathValue>()
  for (const [trigger, guards] of triggers) {
    // Non-event rule guards receive only the trigger type, never the platform
    // payload. For example an actor's output is unrelated to GO(output: boolean).
    const event = trigger === "lifecycle" ? undefined : trigger
    const declared = new Set(event?.params.map((p) => p.name))
    const facts = new Map<string, Value>()
    function reportArgument(node: CallOrPathValue, path: string, owner: FactDecl | RuleArm) {
      if (warned.has(node)) return
      const rule = isRuleArm(owner) ? owner.$container : undefined
      const site = isFactDecl(owner)
        ? `fact 'facts.${owner.name}'`
        : `a condition of ruleset '${owner.$container.name}'`
      if (event) {
        warned.add(node)
        accept(
          "error",
          `Event '${event.name}' lacks '${path}', required by a constructor in ${site}. Check event.type before constructing the value.`,
          {
            node,
            property: "path",
            code: rule ? "missing-condition-event-field" : "missing-fact-event-field",
          },
        )
        return
      }
      // Every evaluation computes all facts. Only the selected rule's
      // conditions can run, even when it shares facts with other rules.
      const reason = `can evaluate ${site}, whose constructor requires '${path}'. This lifecycle event provides only event.type.`
      for (const guard of guards) {
        const ref = guard.ruleset.ref
        if (!ref || (rule && ref !== rule)) continue
        accept("error", `Guard ruleset '${ref.name}' ${reason}`, {
          node: guard,
          property: "ruleset",
          code: "missing-guard-event-field",
        })
      }
      for (const choice of choices) {
        if (rule && choice.selector !== rule.name) continue
        accept("error", `Choice ruleset '${choice.selector}' ${reason}`, {
          node: choice,
          property: "selector",
          code: "missing-choice-event-field",
        })
      }
    }
    function report(node: CallOrPathValue, path: string) {
      const arm = AstUtils.getContainerOfType(node, isRuleArm)
      for (const guard of guards) {
        if (!guard.ruleset.ref || (arm && guard.ruleset.ref !== arm.$container)) continue
        accept(
          "error",
          `Guard ruleset '${guard.ruleset.ref.name}' requires '${path}', which is unavailable on this transition. Check event.type before reading the field or provide a fallback value.`,
          { node: guard, property: "ruleset", code: "missing-guard-event-field" },
        )
      }
      // A single declared counterexample per read is sufficient.
      if (!event || warned.has(node)) return
      warned.add(node)
      accept(
        "warning",
        `Event '${event.name}' lacks '${path}', required by ${arm ? "this arm" : "an eagerly evaluated fact"}. Move the read behind an event.type check or provide a fallback value.`,
        { node, property: "path", code: "missing-event-field" },
      )
    }

    function value(node: ValueExpr, locals?: Set<string>, definite = true, numeric = false): Value {
      if (isLiteralValue(node)) return evaluateLiteral(node.value)
      if (isNullValue(node)) return null
      if (isGroup(node)) {
        const inner = groupValue(node)
        // Condition parentheses were stripped by unwrapRule. A remaining
        // value group requires a number, even if it contains just a path.
        return inner ? value(inner, locals, definite, true) : unknown
      }
      if (isNegated(node)) {
        const n = value(node.operand, locals, definite, true)
        return typeof n === "number" ? -n : unknown
      }
      if (isArithmetic(node)) {
        const left = value(node.left, locals, definite, true)
        const right = value(node.right, locals, definite, true)
        if (typeof left !== "number" || typeof right !== "number") return unknown
        const n = applyOperator(node.op, left, right)
        return Number.isFinite(n) ? n : unknown
      }
      if (node.isCall) {
        for (const arg of node.args) value(arg, locals, definite)
        return unknown
      }
      const path = origin(node, locals)
      if (!event && (path === "event" || path instanceof Map)) {
        const target = registry.expectedPaths.get(node)
        const owner = target && eagerOwner(node)
        if (owner && inputs.losesLifecyclePayload(node, target))
          reportArgument(node, node.path, owner)
      }
      if (path === "event") return declared
      if (path === "event.type") return event?.name ?? lifecycleType
      if (path === "event.type.length") return event?.name.length ?? lifecycleLength
      if (typeof path === "string") {
        const keys = path.split(".").slice(1)
        const field = keys[0]
        if (
          field &&
          fields.has(field) &&
          (!declared.has(field) || (event && keys.length > 1 && missingNested(event, path)))
        ) {
          // Numeric operands are mandatory even in an optional result. Keep
          // requiredPaths for direct reads so runtime errors point at the operation.
          const required = registry.requiredPaths.has(node)
          const owner = required && eagerOwner(node)
          if (owner) {
            if (typeof inferred(node, locals) === "string") reportArgument(node, path, owner)
          } else if (definite && !declared.has(field) && (numeric || required)) report(node, path)
          return undefined
        }
      }
      if (!locals?.has("facts") && facts.has(node.path)) return facts.get(node.path)
      return unknown
    }

    for (const { name, expr: raw } of ordered) {
      const expr = unwrapRule(raw)
      const direct = isRuleCompareOrMatch(expr) && !expr.compOp && !expr.isMatch
      facts.set("facts." + name, direct ? value(expr.subject) : condition(expr, value))
    }

    for (const rule of machine.rulesets) {
      const first = !rule.strategy || rule.strategy === "first"
      let fallback: RuleArm | undefined
      let possible = false
      for (const arm of rule.arms) {
        if (!first && arm.wildcard) {
          fallback ??= arm
          continue
        }
        const definite = !first || !possible
        const hit = arm.condition ? condition(arm.condition, value, undefined, definite) : true
        if (hit === false) continue
        // Any possible hit blocks a definite fallback. Aggregations can still
        // have other matching non-wildcard arms.
        possible = true
        if (hit === true && definite && arm.result) value(arm.result, bindings(arm.condition))
        if (first && hit === true) break
      }
      if (!possible && fallback?.result) value(fallback.result)
    }
  }
}
