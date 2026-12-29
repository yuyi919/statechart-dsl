import { builtinVariant } from "./builtin-adt.js"
import { eventCase } from "./optional-events.js"
import { AstUtils } from "langium"
import { checkConditionDeclarations } from "./predicates.js"
import { unwrapRule } from "./numeric.js"
import {
  inferRuleResult,
  needsRuleInference,
  ruleItemType,
  rulesetReturnType,
} from "./ruleset-result.js"
import { renderTypeExpr } from "./render-type.js"
import {
  isCallOrPathValue,
  isConstructorPattern,
  isLiteralValue,
  isGuardDecl,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  type EventDomain,
  type RuleExpr,
} from "./generated/ast.js"
import { checkMissingEventFields } from "./missing-event-field.js"
import { isConditionDeclaration, resolvePatternBinding } from "./module-symbols.js"
import { comparisonIssue, literalType, type ValueType } from "./value-types.js"
import type { MachineAnalysis } from "./machine-analysis.js"
import { bind, matchingType } from "./value-patterns.js"
import type { Scope, ValueChecks } from "./value-scope.js"

export function createRuleChecks(values: ValueChecks) {
  const { machine, facts, accept, check, numbers, types, runtime } = values

  // Facts have already been captured. A positive check protects a later
  // constructor in the same short-circuit condition, never a sibling arm.
  function checkedFacts(expr: RuleExpr, scope: Scope): Scope {
    expr = unwrapRule(expr)
    if (isRuleBinaryExpr(expr) && expr.op === "and")
      return checkedFacts(expr.right, checkedFacts(expr.left, scope))
    if (!isRuleCompareOrMatch(expr) || !facts.isFacts(scope.get("facts"))) return scope
    const { subject, right, pattern } = expr
    if (expr.compOp === "==" && right && facts.isEvent(scope.get("event"))) {
      const [path, literal] = isLiteralValue(subject) ? [right, subject] : [subject, right]
      if (isCallOrPathValue(path) && path.path === "event.type" && isLiteralValue(literal))
        return new Map(scope).set(path.path, [literalType(literal.value)])
    }
    if (
      !isCallOrPathValue(subject) ||
      subject.isCall ||
      !isConstructorPattern(pattern) ||
      !["number", "boolean", "string"].includes(pattern.name)
    )
      return scope
    const [root, ...path] = subject.path.split(".")
    if (
      !path.length ||
      (root !== "facts" && (root !== "event" || !facts.isEvent(scope.get("event"))))
    )
      return scope
    // Only the value of a fact itself is captured. Repeated projections
    // can invoke a getter again, so keep their concrete payload types.
    const actual = types.project(scope.get(root)!, path, "match")
    if (!actual) return scope
    const present = actual.filter((t) => t !== "undefined")
    if (types.accepts([pattern.name], present)) return new Map(scope).set(subject.path, present)
    return root === "facts" && path.length === 1
      ? new Map(scope).set(subject.path, [pattern.name])
      : scope
  }

  function checkWhere(clause: RuleExpr, local: Scope) {
    // Method callers own a fresh scope for this arm. Keep temporary path
    // checks in the condition only. Export only proof about the very same
    // lexical binding, never names introduced by a nested pattern.
    let flow = local
    function visit(expr: RuleExpr) {
      expr = unwrapRule(expr)
      if (isRuleBinaryExpr(expr) && expr.op === "and") {
        visit(expr.left)
        visit(expr.right)
        return
      }
      condition(expr, flow)
      flow = checkedFacts(expr, flow)
      if (!isRuleCompareOrMatch(expr) || !expr.pattern) return
      const { subject, pattern } = expr
      if (!isCallOrPathValue(subject) || subject.isCall || subject.path.includes(".")) return
      const name = subject.path
      const current = local.get(name)
      if (!current || !resolvePatternBinding(subject, name)) return
      const proven = matchingType(current, pattern, types)
      if (!proven.length) return
      local.set(name, proven)
      flow.set(name, proven)
    }
    visit(clause)
  }

  function condition(expr: RuleExpr, scope: Scope): Scope {
    expr = unwrapRule(expr)
    if (isRuleBinaryExpr(expr)) {
      condition(expr.left, scope)
      condition(expr.right, expr.op === "and" ? checkedFacts(expr.left, scope) : scope)
    } else if (isRuleUnaryNot(expr)) condition(expr.operand, scope)
    else {
      const subject = check(expr.subject, undefined, scope)
      if (
        !expr.pattern &&
        !expr.compOp &&
        subject &&
        (!subject.length || subject.some((t) => t !== "true" && t !== "false" && t !== "boolean"))
      ) {
        const owner = AstUtils.getContainerOfType(expr, isConditionDeclaration)
        if (owner)
          accept(
            "error",
            `A ${isGuardDecl(owner) ? "guard default" : "predicate"} condition must be boolean. Compare explicitly or use a type test.`,
            {
              node: expr.subject,
              code: isGuardDecl(owner) ? "guard-default-boolean" : "predicate-boolean",
            },
          )
      }
      if (expr.right) {
        const right = check(expr.right, undefined, scope)
        if (expr.compOp && subject && right) {
          const message = comparisonIssue(expr.compOp, subject, right)
          if (message)
            accept("error", message, { node: expr.right, code: "incompatible-comparison" })
        }
      }
      if (expr.pattern) {
        const local = new Map(scope)
        bind(expr.pattern, subject ?? ["any"], local, types, accept)
        if (expr.whereClause) checkWhere(expr.whereClause, local)
        return local
      }
    }
    return scope
  }

  function checkRules(analysis?: MachineAnalysis) {
    if (analysis) checkConditionDeclarations(values, condition)
    const rules: Scope = new Map(runtime)
    function selectDomain(domain?: EventDomain) {
      const visible = facts.scope(domain)
      rules.set("event", visible.event)
      rules.set("facts", visible.facts)
    }
    for (const fact of facts.sorted.ordered) {
      selectDomain(fact.$container.domain)
      const { name } = fact
      const expr = unwrapRule(fact.expr)
      if (isRuleCompareOrMatch(expr) && !expr.compOp && !expr.isMatch) {
        const type = check(expr.subject, undefined, rules) ?? ["any"]
        numbers.rememberFact(name, expr.subject, type)
        facts.add(fact, type, expr.subject)
      } else {
        condition(expr, rules)
        facts.add(fact, ["boolean"])
      }
    }
    for (const rule of machine.rulesets) {
      selectDomain(rule.domain)
      const local = new Map(rules)
      const param = rule.parameter
      if (param) {
        if (["ctx", "context", "event", "input", "facts"].includes(param.name))
          accept(
            "error",
            `'${param.name}' is a reserved value root. Give the business parameter a different name.`,
            {
              node: param,
              property: "name",
              code: "rule-parameter-name",
            },
          )
        else local.set(param.name, types.resolve(param.type))
      }
      const infer = needsRuleInference(rule)
      const results: ValueType[] = []
      const expected = infer ? undefined : ruleItemType(rule, types, accept)
      for (const arm of rule.arms) {
        let scope = arm.condition ? condition(arm.condition, local) : local
        const inner = eventCase(arm)?.inner
        if (inner) {
          scope = new Map(local)
          bind(
            inner,
            types.payload(local.get("event")!, builtinVariant("Option.Some")!),
            scope,
            types,
            accept,
          )
          if (arm.whereClause) checkWhere(arm.whereClause, scope)
        }
        if (!arm.result) continue
        const actual = check(arm.result, undefined, scope)
        if (actual && !expected) results.push(actual)
        if (expected && actual && !types.accepts(expected, actual))
          accept(
            "error",
            `Value '${arm.result.$cstNode?.text}' is not assignable to ruleset '${rule.name}' result type '${renderTypeExpr(rulesetReturnType(rule))}'.`,
            { node: arm.result, code: "ruleset-result-type" },
          )
      }
      if (infer) inferRuleResult(rule, results, types, accept)
    }
    if (analysis) checkMissingEventFields(machine, facts, accept, analysis)
  }
  return { checkRules, checkWhere }
}
