import { businessArgument, businessTags, eventContract } from "./event-domains.js"
import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import { isNumericExpression, NumericChecks } from "./numeric-validation.js"
import { protectedRuleKeys } from "./rule-values.js"
import { unwrapRule } from "./numeric.js"
import { checkBuiltinCall } from "./builtin-predicates/validation.js"
import { builtinVariant } from "./builtin-adt.js"
import { resolveConstructor } from "./constructors.js"
import {
  isAfterTransition,
  isCallOrPathValue,
  isChoiceState,
  isContextSection,
  isDirectTransitionBody,
  isEventTransition,
  isFactDecl,
  isGroup,
  isInputSection,
  isInvokeBranch,
  isLiteralValue,
  isMatchTransitionBody,
  isNullValue,
  isGuardDecl,
  isPureGuardCall,
  type PureGuardCall,
  isRuleArm,
  isRulesetGuard,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  isValueExpr,
  type CallOrPathValue,
  type Machine,
  type RuleExpr,
  type RulesetDecl,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"
import type { FactTypes } from "./fact-types.js"
import {
  collectPatternBindings,
  lexicalParameter,
  isConditionDeclaration,
  resolvePatternBinding,
  resolveCall,
} from "./module-symbols.js"
import { tokens } from "./symbol-links.js"
import { literalType, type ValueTypes, type ValueType } from "./value-types.js"

export type Scope = Map<string, ValueType>

// Observe the immediate argument only. In log(Box(x)) a bad x belongs to
// Box, even when the outer action is checked via a shared transition.
function mismatchCode(node: ValueExpr) {
  const owner = node.$container
  switch (owner.$type) {
    case "ActionCall":
      return owner.kind ? "event-argument-type" : "action-argument-type"
    case "GuardCall":
      return "guard-argument-type"
    case "Invoke":
      return "actor-argument-type"
    case "ChildInput":
      return "child-input-type"
    case "CallOrPathValue":
      return "constructor-argument-type"
    default:
      return "value-type-mismatch"
  }
}

// Only inspect rejected reads. Valid outer bindings may share a name with a
// pattern inside a boolean expression, and remain visible outside that pattern.
function crossesBooleanBinding(node: CallOrPathValue, name: string): boolean {
  if (node.isCall) return false
  const names = new Set<string>()
  function collect(expr: RuleExpr) {
    expr = unwrapRule(expr)
    if (isRuleBinaryExpr(expr)) {
      collect(expr.left)
      collect(expr.right)
    } else if (isRuleUnaryNot(expr)) collect(expr.operand)
    else if (isRuleCompareOrMatch(expr)) collectPatternBindings(expr.pattern, names)
  }
  for (let child: AstNode = node; child.$container; child = child.$container) {
    const parent = child.$container
    if (isRuleBinaryExpr(parent)) collect(parent.left === child ? parent.right : parent.left)
    if (isRuleArm(parent) && parent.result === child) {
      let condition = parent.condition && unwrapRule(parent.condition)
      while (isRuleUnaryNot(condition)) condition = unwrapRule(condition.operand)
      if (isRuleBinaryExpr(condition)) collect(condition)
    }
    if (names.has(name)) return true
  }
  return false
}

export function outerValue(node: ValueExpr) {
  for (;;) {
    const parent = node.$container
    if (isValueExpr(parent)) node = parent
    else if (isRuleCompareOrMatch(parent) && isGroup(parent.$container)) node = parent.$container
    else return node
  }
}

export function isStateArgument(node: ValueExpr) {
  const property = outerValue(node).$containerProperty
  return property === "initialArgs" || property === "targetArgs"
}

// The routing scope already checks state input, the exact event and any
// pattern bindings that shadow those roots. Skip legacy global checks there.
export function isRoutingValue(node: CallOrPathValue, strictTransitions: boolean) {
  return AstUtils.hasContainerOfType(
    node,
    (n) =>
      isMatchTransitionBody(n) ||
      isChoiceState(n) ||
      isRulesetGuard(n) ||
      (isInvokeBranch(n) && (!!n.selector || strictTransitions)) ||
      (isDirectTransitionBody(n) &&
        (strictTransitions || n.$container.additionalEvents.length > 0)) ||
      (strictTransitions && isAfterTransition(n)),
  )
}

export type ValueChecks = ReturnType<typeof createValueChecks>

// Preserve the identity of static, initializer and runtime scopes. Each
// pattern arm forks its own map; no local proof escapes the current check.
export function createValueChecks(
  machine: Machine,
  types: ValueTypes,
  facts: FactTypes,
  accept: ValidationAcceptor,
) {
  const input = machine.sections.find(isInputSection)
  const context = machine.sections.filter(isContextSection).flatMap((section) => section.fields)
  const staticScope: Scope = new Map()
  const ctx: ValueType = [{ fields: context }]
  const runtime: Scope = new Map([
    ["ctx", ctx],
    ["context", ctx],
  ])
  const init: Scope = new Map()
  if (input) init.set("input", [{ fields: input.fields }])

  function checkCall(
    node: CallOrPathValue | PureGuardCall,
    scope: Scope,
  ): ValueType | null | undefined {
    const target = resolveCall(node)
    const at = { node, property: "path" } as const
    if (target?.kind === "builtin") {
      checkBuiltinCall(node, target.spec, types, scope, accept)
      return ["boolean"]
    }
    if (target?.kind === "predicate") {
      const { decl } = target
      if (scope === init || scope === staticScope)
        accept("error", "Predicates cannot run in initial arguments or context defaults.", {
          ...at,
          code: "static-predicate-call",
        })
      if (node.args.length !== decl.params.length)
        accept(
          "error",
          `Predicate '${node.path}' expects ${decl.params.length} argument(s), but got ${node.args.length}.`,
          { ...at, code: "predicate-arity" },
        )
      node.args.forEach((arg, i) => {
        const actual = check(arg, undefined, scope)
        const expected = decl.params[i]?.type
        if (actual && expected) checkAssignment(arg, actual, expected, "predicate-argument-type")
      })
      return ["boolean"]
    }
    const owner = !target && AstUtils.getContainerOfType(node, isConditionDeclaration)
    if (owner && isGuardDecl(owner)) {
      accept(
        "error",
        `Unknown or unavailable call '${node.path}'. A guard default may call pure predicates and constructors only.`,
        { ...at, code: "guard-default-call" },
      )
      return
    }
    if (isPureGuardCall(node) || owner) {
      const message = target
        ? `Constructor '${node.path}' cannot be a guard leaf.`
        : `Unknown or unavailable predicate '${node.path}'. Host guards require 'guard' in a transition. Rulesets cannot be called as predicates.`
      accept("error", message, { ...at, code: "predicate-call-unavailable" })
      return
    }
    // Only constructors continue through the payload and ADT checks below.
    return null
  }

  function infer(node: CallOrPathValue, scope: Scope, operand = false): ValueType | undefined {
    if (!node.path || facts.invalidReads.has(node)) return
    if (node.isCall) {
      const result = checkCall(node, scope)
      if (result !== null) return result
    }
    const [root, ...path] = node.path.split(".")
    const source = scope.get(root!)
    if (source && !node.isCall) {
      if (facts.isFacts(source) && !path.length && AstUtils.hasContainerOfType(node, isFactDecl)) {
        accept(
          "error",
          "Cyclic dependency on the complete facts record. Read an individual fact instead.",
          { node, property: "path", code: "fact-cycle" },
        )
        return
      }
      if (
        path.some((key) => protectedRuleKeys.has(key)) &&
        AstUtils.hasContainerOfType(
          node,
          (n) => isRuleArm(n) || isFactDecl(n) || isConditionDeclaration(n),
        )
      ) {
        accept(
          "error",
          `Protected key in rule path '${node.path}'. Use a pattern to bind an own field or rename it.`,
          { node, property: "path", code: "protected-rule-path" },
        )
        return
      }
      const rulePath = (facts.isEvent(source) || facts.isFacts(source)) && path.length > 0
      const parent = node.$container
      const required = facts.registry.requiredPaths.has(node)
      const match =
        path.length > 1 && (required || (isRuleCompareOrMatch(parent) && parent.isMatch))
      const projected =
        (root === "facts" || root === "event") &&
        !lexicalParameter(node, root) &&
        !rulePath &&
        path.length &&
        !resolvePatternBinding(node, root)
      let missing: number | undefined
      const unknownField = (index: number) => {
        missing = index
      }
      const result = types.project(
        source,
        path,
        rulePath ? (match ? "match" : "rule") : projected ? "match" : "strict",
        rulePath ? unknownField : undefined,
      )
      if (result && rulePath) {
        const checked = scope.get(node.path)
        if (checked || !result.includes("undefined")) return checked ?? result
        const outer = outerValue(node)
        // The selected-result contract checks each required path lazily.
        if (
          (required || operand) &&
          isRuleArm(outer.$container) &&
          outer.$container.result === outer
        )
          return result.filter((t) => t !== "undefined")
        // Missing event alternatives get reachability-aware diagnostics.
        // A declared optional path still has undefined on its own event.
        if (required || operand) {
          const origin = facts.inferred(node)
          if (typeof origin === "string") {
            const declared = facts.declarations(origin)
            const selected = facts.isEvent(scope.get("event")) && scope.get("event.type")?.[0]
            const domain = eventContract(node)?.domain
            const present = domain?.events.flatMap(({ ref }) =>
              ref && (!selected || JSON.stringify(ref.name) === selected)
                ? (declared.get(ref) ?? [])
                : [],
            )
            if (present?.length) return present
          }
        }
        return result
      }
      // A legal path through the union can be wholly absent on this trigger.
      if (
        !result &&
        projected &&
        root === "facts" &&
        types.project(facts.shared, path, "match", unknownField)
      )
        return ["undefined"]
      if (missing !== undefined) {
        facts.invalidReads.add(node)
        const field = path.slice(0, missing + 1).join(".")
        const range = tokens(node, "path")[missing + 1]?.range
        const event = facts.isEvent(source)
        accept(
          "error",
          `Unknown field '${root}.${field}'. Check the field name against the declaration.`,
          {
            node,
            code: event ? "event-domain-field" : "unknown-fact-field",
            ...(range && { range }),
          },
        )
        return
      }
      if (!result)
        accept("error", `Unknown field '${node.path}'.`, {
          node,
          property: "path",
          code: AstUtils.hasContainerOfType(node, isGuardDecl)
            ? "unknown-guard-field"
            : "unknown-field",
        })
      return result
    }
    if (!node.isCall && ["ctx", "context", "event", "input", "facts"].includes(root!)) {
      const owner = AstUtils.getContainerOfType(node, isConditionDeclaration)
      if (owner) {
        const guard = isGuardDecl(owner)
        if (guard && root === "ctx") {
          accept(
            "error",
            "This machine declares no context fields. Declare a context field or pass a guard parameter.",
            {
              node,
              property: "path",
              code: "guard-default-context",
            },
          )
          return
        }
        accept(
          "error",
          `${guard ? "Guard defaults" : "Predicates"} cannot capture '${root}'. Pass the value as a typed parameter.`,
          {
            node,
            property: "path",
            code: guard ? "guard-default-capture" : "predicate-capture",
          },
        )
        return
      }
    }
    const variant = !types.declarations.has(root!) && builtinVariant(node.path)
    if (variant) {
      const count = variant.payload ? 1 : 0
      if (node.args.length !== count || !!node.isCall !== !!count)
        accept("error", `Constructor '${node.path}' expects ${count} argument(s).`, {
          node,
          code: "constructor-arity",
        })
      // Keep the inferred payload itself, including open projections.
      const args = node.args.map((arg) => check(arg, undefined, scope) ?? ["never"])
      const payload = args.length === 1 ? args[0]! : args.flat()
      return [{ variant, payload }]
    }
    const ctor = resolveConstructor(types.declarations, node.path)
    const params = ctor?.params
    if ((!params || ctor.error) && crossesBooleanBinding(node, root!)) {
      accept(
        "error",
        `Pattern binding '${root}' is unavailable across 'and' or 'or'. Read '${root}' in the pattern's 'if' condition or the result of a top-level 'is' arm. Split alternatives into separate arms.`,
        { node, property: "path", code: "pattern-binding-out-of-scope" },
      )
      return
    }
    if (!params) {
      const [code, message] =
        scope === staticScope
          ? ["non-static-initial", "Initial state arguments must be static values."]
          : root === "input"
            ? scope === init && !input
              ? ["undeclared-input", "Declare machine input before reading it."]
              : [
                  "unavailable-input",
                  "Machine input is only available in context initializers. Declare parameters on this state to read local input.",
                ]
            : ["unavailable-value", `Unknown or unavailable value '${node.path}'.`]
      accept("error", message, { node, property: "path", code })
      return
    }
    if (ctor.error && !node.isCall && !params.length)
      accept("error", `Constructor '${node.path}' requires parentheses. Use ${node.path}().`, {
        node,
        code: "constructor-parentheses",
      })
    else if (
      node.args.length !== params.length ||
      !!node.isCall !== (!!params.length || !!ctor.error)
    ) {
      accept("error", `Constructor '${node.path}' expects ${params.length} argument(s).`, {
        node,
        code: "constructor-arity",
      })
    }
    node.args.forEach((arg, i) => check(arg, params[i]?.type, scope))
    return [ctor.owner]
  }

  const numbers = new NumericChecks(accept)
  function check(
    node: ValueExpr,
    expected: TypeExpr | undefined,
    scope: Scope,
    operand = false,
  ): ValueType | undefined {
    if (!node) return
    const actual = isLiteralValue(node)
      ? [literalType(node.value)]
      : isNullValue(node)
        ? ["null"]
        : isNumericExpression(node)
          ? numbers.check(node, scope === init || scope === staticScope, (value) =>
              check(value, undefined, scope, true),
            )
          : infer(node, scope, operand)
    if (actual && expected) checkAssignment(node, actual, expected)
    return actual
  }

  function checkAssignment(node: ValueExpr, actual: ValueType, expected: TypeExpr, code?: string) {
    const target = types.resolve(expected)
    if (!types.accepts(target, actual)) {
      const missing = actual.includes("undefined") && !types.accepts(target, ["undefined"])
      accept(
        "error",
        `Value '${node.$cstNode?.text}' is not assignable to type '${expected.$cstNode?.text}'.` +
          (missing ? " It may be undefined. Check the value first or accept undefined here." : ""),
        { node, code: missing ? "possibly-undefined" : (code ?? mismatchCode(node)) },
      )
    }
  }

  function checkRuleArgument(rule: RulesetDecl | undefined, args: ValueExpr[], scope: Scope) {
    const arg = businessArgument(rule, args)
    if (!rule?.parameter || !arg) return
    for (const node of AstUtils.streamAst(arg)) {
      if (!isCallOrPathValue(node) || node.isCall) continue
      if (
        (node.path === "event.type" || node.path?.startsWith("event.type.")) &&
        !AstUtils.hasContainerOfType(node, isEventTransition)
      ) {
        const choice = AstUtils.getContainerOfType(node, isChoiceState)
        if (!choice || !businessTags(facts.triggers.get(choice))) {
          accept(
            "error",
            "Only business events have a portable 'event.type'. Pass a value such as 'event.output' on invocation completion.",
            {
              node,
              property: "path",
              code: "rule-argument-scope",
            },
          )
          return
        }
      }
      const event = node.path === "event"
      if (!event && node.path?.split(".")[0] !== "facts") continue
      accept(
        "error",
        event
          ? "Pass a field as the business argument. The whole event belongs only in the 'event:' slot."
          : "Rule arguments run before facts. Pass the source value instead of reading 'facts'.",
        { node, property: "path", code: "rule-argument-scope" },
      )
      return
    }
    const actual = check(arg, undefined, scope)
    if (actual) checkAssignment(arg, actual, rule.parameter.type, "rule-argument-type")
  }

  return {
    machine,
    context,
    types,
    facts,
    accept,
    check,
    infer,
    checkAssignment,
    checkRuleArgument,
    checkCall,
    numbers,
    runtime,
    init,
    staticScope,
  }
}
