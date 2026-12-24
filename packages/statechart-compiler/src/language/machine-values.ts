import { isNumericExpression, NumericChecks } from "./numeric-validation.js"
import { protectedRuleKeys } from "./rule-values.js"
import { unwrapRule } from "./numeric.js"
import { rulesetReturnType } from "./ruleset-result.js"
import { renderTypeExpr } from "./render-type.js"
import { builtinVariant } from "./builtin-adt.js"
import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import { checkCoverage, selectorResult } from "./pattern-coverage.js"
import { bindingName, resolveConstructor } from "./constructors.js"
import {
  isRuleArm,
  isErrorDecl,
  isNamedTypeRef,
  isFactDecl,
  isMachine,
  isMatchTransitionBody,
  isNamedPatternArg,
  isRuleBinaryExpr,
  isRuleUnaryNot,
  type RuleExpr,
  isAssignment,
  isActionCall,
  isGuard,
  isGuardCall,
  isInvoke,
  isCompoundState,
  isChoiceArm,
  isChoiceState,
  isCompletionTransition,
  isStateNode,
  type ChoiceState,
  type MatchArm,
  type ChoiceArm,
  type MatchTransitionBody,
  type StateNode,
  isRegion,
  isAfterTransition,
  isDirectTransitionBody,
  isCallOrPathValue,
  isGroup,
  isValueExpr,
  isConstructorPattern,
  isContextSection,
  isEventTransition,
  isEventsSection,
  isInternalEventsSection,
  isEmittedSection,
  isLifecycleHook,
  type ActionCall,
  isFieldDecl,
  isFinalState,
  isInputSection,
  isInvokeBranch,
  isLiteralValue,
  isLiteralPattern,
  isMatchArm,
  isNullValue,
  isOutputSection,
  isRecordPattern,
  isRuleCompareOrMatch,
  type Assignment,
  type CallOrPathValue,
  type Machine,
  type RecordPatternField,
  type Pattern,
  type Section,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"
import {
  childInvoke,
  childDiagnostics,
  resolveChildren,
  checkChildInputs,
} from "./child-invokes.js"
import { checkChoice, checkChoiceCycles } from "./choice.js"
import { StateEntry } from "./state-entry.js"
import { buildTypeRegistry } from "./rule-types.js"
import { checkMissingEventFields } from "./missing-event-field.js"
import { FactTypes } from "./fact-types.js"
import {
  collectPatternBindings,
  getModuleSymbols,
  typeDeclaration,
  machineTypes,
  referencedTypeName,
  resolvePatternBinding,
  usedBuiltins,
} from "./module-symbols.js"
import { literalType, ValueTypes, type ValueType } from "./value-types.js"

type Scope = Map<string, ValueType>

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

function outerValue(node: ValueExpr) {
  for (;;) {
    const parent = node.$container
    if (isValueExpr(parent)) node = parent
    else if (isRuleCompareOrMatch(parent) && isGroup(parent.$container)) node = parent.$container
    else return node
  }
}

function usesNumericValues(node: AstNode) {
  return AstUtils.streamAst(node).some(isNumericExpression)
}

export function isStateArgument(node: ValueExpr) {
  const property = outerValue(node).$containerProperty
  return property === "initialArgs" || property === "targetArgs"
}

// A guard expression introduces a strict transition scope, including sibling
// handlers. Rules cannot export their facts or bindings into any of them.
export function usesGuardExpressions(machine: Machine) {
  return AstUtils.streamAllContents(machine).some((n) => isGuard(n) && !isGuardCall(n))
}

// The routing scope already checks state input, the exact event and any
// pattern bindings that shadow those roots. Skip legacy global checks there.
export function isRoutingValue(node: CallOrPathValue, strictTransitions: boolean) {
  return AstUtils.hasContainerOfType(
    node,
    (n) =>
      isMatchArm(n) ||
      isChoiceArm(n) ||
      (isInvokeBranch(n) && (!!n.selector || strictTransitions)) ||
      (strictTransitions && (isDirectTransitionBody(n) || isAfterTransition(n))),
  )
}

function openType(atom: ValueType[number]) {
  return atom === "any" || atom === "unknown" || atom === "object"
}

// Host records are open. An extra own key can occur on an alternative
// which does not declare it. Checking that key cannot prove its value type.
function recordShape(atom: ValueType[number]) {
  return (
    openType(atom) ||
    (typeof atom !== "string" && !("variant" in atom) && !("fields" in atom && atom.dataVariant))
  )
}

// A successful pattern refines the captured value, never a later read of
// one of its properties. In particular, an own key can hold undefined.
function matchingType(subject: ValueType, pattern: Pattern, types: ValueTypes): ValueType {
  if (isRecordPattern(pattern)) return subject.filter(recordShape)
  if (isLiteralPattern(pattern)) return [pattern.value ? literalType(pattern.value) : "null"]
  if (!isConstructorPattern(pattern) || bindingName(pattern)) return subject
  const name = pattern.name
  if (["string", "boolean", "number"].includes(name)) {
    if (subject.includes("unknown") || subject.includes("any")) return [name]
    return subject.filter((atom) => types.accepts([name], [atom]))
  }
  const ctor = resolveConstructor(types.declarations, name)
  // Data/newtype tags identify a case. They do not validate unknown payloads.
  if (ctor && !ctor.error && subject.some(recordShape)) return subject
  // Keep the nominal owner for whole-value arguments while exposing only
  // the selected data variant's payload to subsequent projections.
  if (ctor && name.includes("."))
    return [{ fields: [...ctor.params], dataVariant: { owner: ctor.owner, name } }]
  if (ctor) return [ctor.owner]
  const variant = builtinVariant(name)
  if (!variant) return subject
  if (subject.some(recordShape)) return [{ variant, payload: variant.payload ? ["unknown"] : [] }]
  return subject.filter(
    (atom) => typeof atom !== "string" && "variant" in atom && atom.variant === variant,
  )
}

function bind(
  pattern: Pattern,
  subject: ValueType,
  scope: Scope,
  types: ValueTypes,
  accept: ValidationAcceptor,
) {
  const bindings = new Set<string>()
  function add(name: string, value: ValueType, node: Pattern | RecordPatternField) {
    if (bindings.has(name)) accept("error", `Duplicate pattern binding '${name}'.`, { node })
    bindings.add(name)
    scope.set(name, value)
  }
  function checkPattern(node: Pattern, subject: ValueType, key: string) {
    const differentVariant =
      isConstructorPattern(node) &&
      subject.length > 0 &&
      subject.every(
        (t) =>
          typeof t !== "string" &&
          "fields" in t &&
          t.dataVariant &&
          t.dataVariant.name !== node.name,
      )
    if (
      differentVariant ||
      (!types.accepts(subject, [key]) && !subject.some((atom) => types.accepts([key], [atom])))
    )
      accept("error", `Pattern '${node.$cstNode?.text}' cannot match the selected type.`, { node })
  }
  function visit(pattern: Pattern, subject: ValueType) {
    if (isLiteralPattern(pattern))
      checkPattern(pattern, subject, pattern.value ? literalType(pattern.value) : "null")
    if (isRecordPattern(pattern)) {
      const records = subject.filter(recordShape)
      // Check pattern feasibility separately from the type of a capture.
      if (
        !records.some(
          (atom) =>
            openType(atom) || pattern.fields.every((field) => types.project([atom], [field.name])),
        )
      )
        accept("error", "Record pattern cannot match the selected type.", { node: pattern })
      const seen = new Set<string>()
      for (const field of pattern.fields) {
        if (seen.has(field.name))
          accept("error", `Duplicate pattern field '${field.name}'.`, {
            node: field,
            property: "name",
          })
        seen.add(field.name)
        const value = types.project(records, [field.name]) ?? ["unknown"]
        if (field.pattern) visit(field.pattern, value)
        else add(field.name, value, field)
      }
    } else if (isConstructorPattern(pattern)) {
      const binding = bindingName(pattern)
      if (binding) return add(binding, subject, pattern)
      const ctor = resolveConstructor(types.declarations, pattern.name)
      const variant =
        !types.declarations.has(pattern.name.split(".")[0]!) && builtinVariant(pattern.name)
      const primitive = ["number", "string", "boolean"].includes(pattern.name)
      if (!ctor && !primitive && !variant) {
        const model = AstUtils.getContainerOfType(pattern, isMachine)!.$container
        if ((getModuleSymbols(model).byName.get(pattern.name.split(".")[0]!)?.length ?? 0) < 2)
          accept("error", `Unknown constructor pattern '${pattern.name}'.`, {
            node: pattern,
            property: "name",
          })
        return
      }
      let params: readonly { name: string; type: TypeExpr | ValueType }[] = ctor?.params ?? []
      if (variant) {
        if (
          !subject.some(
            (atom) => typeof atom !== "string" && "variant" in atom && atom.variant === variant,
          ) &&
          !subject.some((atom) => atom === "any" || atom === "unknown" || atom === "object")
        )
          accept("error", `Pattern '${pattern.name}' cannot match the selected type.`, {
            node: pattern,
          })
        const type = types.payload(subject, variant)
        if (variant.payload)
          params = [{ name: variant.payload.field, type: type.length ? type : ["unknown"] }]
        if (!!pattern.called !== !!params.length)
          accept("error", `Pattern '${pattern.name}' expects ${params.length} argument(s).`, {
            node: pattern,
          })
      } else checkPattern(pattern, subject, ctor?.owner ?? pattern.name)
      if (ctor?.error && !pattern.called)
        accept(
          "error",
          `Pattern '${pattern.name}' requires parentheses. Use ${pattern.name}(${params.map(() => "_").join(", ")}).`,
          { node: pattern },
        )
      const seen = new Set<string>()
      if (
        pattern.called &&
        pattern.args.length < params.length &&
        !pattern.args.some(isNamedPatternArg)
      )
        accept("error", `Pattern '${pattern.name}' expects ${params.length} argument(s).`, {
          node: pattern,
        })
      // Only nominal errors validate the full payload of an unknown input.
      // A tag and an own key alone do not establish the parameter's type.
      const typedPayload = ctor?.error || !subject.some(openType)
      pattern.args.forEach((arg, i) => {
        const param = isNamedPatternArg(arg)
          ? params.find((p) => p.name === arg.fieldName)
          : params[i]
        if (!param) {
          if (isNamedPatternArg(arg))
            accept("error", `Unknown pattern field '${arg.fieldName}'.`, {
              node: arg,
              property: "fieldName",
            })
          else accept("error", `Unexpected argument in pattern '${pattern.name}'.`, { node: arg })
        } else if (seen.has(param.name))
          accept("error", `Duplicate pattern field '${param.name}'.`, { node: arg })
        if (param) seen.add(param.name)
        visit(arg.pattern, typedPayload && param ? types.resolve(param.type) : ["unknown"])
      })
    }
  }
  visit(pattern, subject)
}

function usesArmConditions(node: AstNode) {
  return (
    (isInvokeBranch(node) && !!node.selector) ||
    ((isMatchArm(node) || isChoiceArm(node)) && !!node.whereClause)
  )
}

// Preserve legacy machines' validation boundary. A machine using any new value
// feature must initialize context before the event and context scopes exist.
export function checksInitializers(machine: Machine): boolean {
  return (
    machine.sections.some(
      (s) =>
        isInputSection(s) ||
        isOutputSection(s) ||
        isInternalEventsSection(s) ||
        isEmittedSection(s),
    ) ||
    AstUtils.streamAllContents(machine).some(
      (n) =>
        (isInvoke(n) && !!n.child) ||
        usesArmConditions(n) ||
        isAssignment(n) ||
        isChoiceState(n) ||
        isCompletionTransition(n) ||
        (isCompoundState(n) && (n.params.length > 0 || n.refinements.length > 0)),
    )
  )
}

export function checkSignatureSection(section: Section, accept: ValidationAcceptor) {
  // Only public signatures require the host to know the nominal brand.
  // Walk declaration identities once per use, including recursive payloads.
  if (section.$type !== "ContextSection" && section.$type !== "InternalEventsSection") {
    for (const node of AstUtils.streamAllContents(section)) {
      if (!isNamedTypeRef(node)) continue
      const decl = typeDeclaration(node)
      if (!decl || decl.$container !== section.$container) continue
      const pending = new Set([decl])
      for (const type of pending) {
        if (isErrorDecl(type)) {
          accept(
            "error",
            `Public contract exposes private error '${type.name}'. Move its declaration to the module top level.`,
            { node, property: "name" },
          )
          continue
        }
        for (const ref of AstUtils.streamAllContents(type)) {
          if (!isNamedTypeRef(ref)) continue
          const dependency = typeDeclaration(ref)
          if (dependency?.$container === section.$container) pending.add(dependency)
        }
      }
    }
  }
  const sections = section.$container.sections
  if (isOutputSection(section) && sections.find(isOutputSection) !== section)
    accept("error", "Duplicate output declaration.", { node: section })
  if (!isInputSection(section)) return
  if (sections.find(isInputSection) !== section) {
    accept("error", "Duplicate input section.", { node: section })
    return
  }
  const keys = new Set<string>()
  for (const node of section.fields) {
    if (keys.has(node.name))
      accept("error", `Duplicate input field '${node.name}'.`, { node, property: "name" })
    keys.add(node.name)
  }
}

export function checkMachineValues(machine: Machine, accept: ValidationAcceptor) {
  // Incomplete editor buffers may contain recovery nodes without their value or pattern.
  if (AstUtils.getDocument(machine).parseResult.parserErrors.length) return
  const children = resolveChildren(machine, accept)
  if (children.size) accept = childDiagnostics(children, accept)
  const declarations = machineTypes(machine)
  // A local pattern name must also be rejected in sibling handlers, even
  // when a plain record result needs no ADT constructors.
  const checkOperations =
    usedBuiltins(declarations, [machine]).length > 0 ||
    declarations.some(isErrorDecl) ||
    AstUtils.streamAllContents(machine).some(usesArmConditions)
  const checkInit = checkOperations || checksInitializers(machine)
  const strictTransitions = usesGuardExpressions(machine)
  for (const section of machine.sections) checkSignatureSection(section, accept)
  const input = machine.sections.find(isInputSection)
  const output = machine.sections.find(isOutputSection)
  const context = machine.sections.filter(isContextSection).flatMap((section) => section.fields)
  const types = new ValueTypes(new Map(declarations.map((d) => [d.name, d])))
  const entry = new StateEntry(context, types, accept)
  const initialValues = new Map<string, ValueType>()
  const staticScope: Scope = new Map()
  const ctx: ValueType = [{ fields: context }]
  const runtime: Scope = new Map([
    ["ctx", ctx],
    ["context", ctx],
  ])
  const init: Scope = new Map()
  if (input) init.set("input", [{ fields: input.fields }])

  if (output && !machine.states.some(isFinalState)) {
    accept("error", "Machine output requires a top-level final state.", { node: output })
  }

  // A missing event parameter is checked against each trigger separately.
  // Keep any undefined from the declaration itself, including nested fields.
  const facts = new FactTypes(machine, types, buildTypeRegistry(machine, declarations))
  const ruleEvent = facts.event
  const rules: Scope = new Map(runtime)
  rules.set("event", ruleEvent)
  rules.set("facts", facts.shared)
  function infer(node: CallOrPathValue, scope: Scope, operand = false): ValueType | undefined {
    if (!node.path) return
    const [root, ...path] = node.path.split(".")
    const source = scope.get(root!)
    if (source && !node.isCall) {
      if (
        source === facts.shared &&
        !path.length &&
        AstUtils.hasContainerOfType(node, isFactDecl)
      ) {
        accept(
          "error",
          "Cyclic dependency on the complete facts record. Read an individual fact instead.",
          { node, property: "path" },
        )
        return
      }
      if (
        path.some((key) => protectedRuleKeys.has(key)) &&
        AstUtils.hasContainerOfType(node, (n) => isRuleArm(n) || isFactDecl(n))
      ) {
        accept(
          "error",
          `Protected key in rule path '${node.path}'. Use a pattern to bind an own field or rename it.`,
          { node, property: "path", code: "protected-rule-path" },
        )
        return
      }
      const rulePath = (source === ruleEvent || source === facts.shared) && path.length > 0
      const parent = node.$container
      const required = facts.registry.requiredPaths.has(node)
      const match =
        path.length > 1 && (required || (isRuleCompareOrMatch(parent) && parent.isMatch))
      const projected =
        (root === "facts" || root === "event") &&
        !rulePath &&
        path.length &&
        !resolvePatternBinding(node, root)
      const result = types.project(
        source,
        path,
        rulePath ? (match ? "match" : "rule") : projected ? "match" : "strict",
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
            const selected = scope.get("event.type")?.[0]
            if (selected && scope.get("event") === ruleEvent) {
              const event = facts.events.find((e) => JSON.stringify(e.name) === selected)
              if (event && !declared.get(event)?.includes("undefined") && declared.has(event))
                return [...declared.values()].flat().filter((t) => t !== "undefined")
            }
            if (declared.size) return [...declared.values()].flat()
          }
        }
        return result
      }
      // A legal path through the union can be wholly absent on this trigger.
      if (!result && projected && root === "facts" && types.project(facts.shared, path, "match"))
        return ["undefined"]
      if (!result) accept("error", `Unknown field '${node.path}'.`, { node, property: "path" })
      return result
    }
    const variant = !types.declarations.has(root!) && builtinVariant(node.path)
    if (variant) {
      const count = variant.payload ? 1 : 0
      if (node.args.length !== count || !!node.isCall !== !!count)
        accept("error", `Constructor '${node.path}' expects ${count} argument(s).`, { node })
      const payload = node.args.flatMap((arg) => check(arg, undefined, scope) ?? ["never"])
      return [{ variant, payload }]
    }
    const ctor = resolveConstructor(types.declarations, node.path)
    const params = ctor?.params
    if ((!params || ctor.error) && crossesBooleanBinding(node, root!)) {
      accept(
        "error",
        `Pattern binding '${root}' is unavailable across 'and' or 'or'. Read '${root}' in the pattern's 'where' condition or the result of a top-level 'is' arm. Split alternatives into separate arms.`,
        { node, property: "path", code: "pattern-binding-out-of-scope" },
      )
      return
    }
    if (!params) {
      const message =
        scope === staticScope
          ? "Initial state arguments must be static values."
          : root === "input"
            ? scope === init && !input
              ? "Declare machine input before reading it."
              : "Machine input is only available in context initializers. Declare parameters on this state to read local input."
            : `Unknown or unavailable value '${node.path}'.`
      accept("error", message, { node, property: "path" })
      return
    }
    if (ctor.error && !node.isCall && !params.length)
      accept("error", `Constructor '${node.path}' requires parentheses. Use ${node.path}().`, {
        node,
      })
    else if (
      node.args.length !== params.length ||
      !!node.isCall !== (!!params.length || !!ctor.error)
    ) {
      accept("error", `Constructor '${node.path}' expects ${params.length} argument(s).`, { node })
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

  function checkAssignment(node: ValueExpr, actual: ValueType, expected: TypeExpr) {
    const target = types.resolve(expected)
    if (!types.accepts(target, actual)) {
      const missing = actual.includes("undefined") && !types.accepts(target, ["undefined"])
      accept(
        "error",
        `Value '${node.$cstNode?.text}' is not assignable to type '${expected.$cstNode?.text}'.` +
          (missing ? " It may be undefined. Check the value first or accept undefined here." : ""),
        missing ? { node, code: "possibly-undefined" } : { node },
      )
    }
  }

  // Facts have already been captured. A positive check protects a later
  // constructor in the same short-circuit condition, never a sibling arm.
  function checkedFacts(expr: RuleExpr, scope: Scope): Scope {
    expr = unwrapRule(expr)
    if (isRuleBinaryExpr(expr) && expr.op === "and")
      return checkedFacts(expr.right, checkedFacts(expr.left, scope))
    if (!isRuleCompareOrMatch(expr) || scope.get("facts") !== facts.shared) return scope
    const { subject, right, pattern } = expr
    if (expr.compOp === "==" && right && scope.get("event") === ruleEvent) {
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
      (root !== "facts" && (root !== "event" || scope.get("event") !== ruleEvent))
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
      if (expr.right) check(expr.right, undefined, scope)
      if (expr.pattern) {
        const local = new Map(scope)
        bind(expr.pattern, subject ?? ["any"], local, types, accept)
        if (expr.whereClause) checkWhere(expr.whereClause, local)
        return local
      }
    }
    return scope
  }
  for (const fact of facts.sorted.ordered) {
    const { name } = fact
    const expr = unwrapRule(fact.expr)
    if (isRuleCompareOrMatch(expr) && !expr.compOp && !expr.isMatch) {
      const type = check(expr.subject, undefined, rules) ?? ["any"]
      numbers.rememberFact(name, expr.subject, type)
      facts.add(name, type, expr.subject)
    } else {
      condition(expr, rules)
      facts.add(name, ["boolean"])
    }
  }
  checkMissingEventFields(machine, facts, accept)
  for (const rule of machine.rulesets) {
    const returnType = rulesetReturnType(rule)
    const result = types.resolve(returnType)
    const [array] = result
    const expected =
      rule.strategy === "collect" &&
      result.length === 1 &&
      array &&
      typeof array !== "string" &&
      "element" in array
        ? array.element
        : result
    for (const arm of rule.arms) {
      const scope = arm.condition ? condition(arm.condition, rules) : rules
      if (!arm.result) continue
      const actual = check(arm.result, undefined, scope)
      if (actual && !types.accepts(expected, actual))
        accept(
          "error",
          `Value '${arm.result.$cstNode?.text}' is not assignable to ruleset '${rule.name}' result type '${renderTypeExpr(returnType)}'.`,
          { node: arm.result },
        )
    }
  }

  function checkInitial(arg: ValueExpr, type?: TypeExpr) {
    check(arg, type, staticScope)
  }

  const choices: ChoiceState[] = []
  const contextOf = (owner: StateNode): ValueType => [
    { fields: [...entry.contextAt(owner).values()] },
  ]
  function stateScope(owner: StateNode) {
    const localCtx = contextOf(owner)
    const scope: Scope = new Map([
      ["ctx", localCtx],
      ["context", localCtx],
    ])
    if (isCompoundState(owner) && owner.params.length)
      scope.set("input", [{ fields: owner.params }])
    return scope
  }
  for (const [call, child] of children) {
    const scope = stateScope(call.$container)
    checkChildInputs(call, child, accept, (expr, expected) => check(expr, expected, scope))
  }
  // Hooks can run during startup or timers, so even a field shared by every
  // public and internal event may be absent.
  function mergedEvent(): ValueType {
    const payload = new Map<string, ValueType>()
    for (const section of machine.sections) {
      if (!isEventsSection(section) && !isInternalEventsSection(section)) continue
      for (const event of section.events) {
        for (const param of event.params) {
          const values = payload.get(param.name) ?? []
          values.push(...types.resolve(param.type))
          payload.set(param.name, values)
        }
      }
    }
    return [
      {
        fields: [
          { name: "type", type: ["string"] },
          ...Array.from(payload, ([name, type]) => ({ name, type, optional: true })),
        ],
      },
    ]
  }
  let hookPayload: ValueType | undefined

  // Legacy host calls defer other type errors to TS. Check for missing
  // values even when no newer feature has enabled full argument validation.
  function checkSlot(
    arg: ValueExpr,
    expected: TypeExpr | undefined,
    scope: Scope,
    strict: boolean,
  ) {
    if (strict) return check(arg, expected, scope)
    if (!isCallOrPathValue(arg) || !arg.path) return
    if (arg.isCall) {
      const ctor = resolveConstructor(types.declarations, arg.path)
      arg.args.forEach((value, i) => checkSlot(value, ctor?.params[i]?.type, scope, false))
      return
    }
    if (!expected) return
    const [root, ...path] = arg.path.split(".")
    const source = scope.get(root!)
    // A direct state input argument has its own check below. Entry/exit and
    // invoke still guard the availability of the triggering event at runtime.
    if (!source || (root === "input" && outerValue(arg) === arg)) return
    const actual =
      source === hookPayload
        ? [...facts.declarations(arg.path).values()].flat()
        : types.project(source, path, "match")
    if (
      actual &&
      (actual.includes("undefined") ||
        types.resolve(expected).some((t) => typeof t !== "string" && "fields" in t))
    )
      checkAssignment(arg, actual, expected)
    else if (!actual && root === "event" && types.project(ruleEvent, path, "match"))
      checkAssignment(arg, ["undefined"], expected)
  }

  function checkAction(action: ActionCall, scope: Scope, strict: boolean) {
    const params = action.action.ref?.params
    const full = strict || !!action.kind || usesNumericValues(action)
    action.args.forEach((arg, i) => checkSlot(arg, params?.[i]?.type, scope, full))
  }

  type Edge = Assignment["$container"]
  function checkEdge(
    edge: Exclude<Edge, MatchArm | ChoiceArm> | MatchTransitionBody | ChoiceState,
  ) {
    const owner = AstUtils.getContainerOfType(edge, isStateNode)!
    const scope = stateScope(owner)
    const event = AstUtils.getContainerOfType(edge, isEventTransition)?.event.ref
    const fields: { name: string; type: TypeExpr | ValueType }[] = [
      { name: "type", type: [event ? JSON.stringify(event.name) : "string"] },
      ...(event?.params ?? []),
    ]
    let output: ValueType | undefined
    if (isInvokeBranch(edge)) {
      const child = children.get(edge.$container)
      const type = child
        ? child.sections.find(isOutputSection)?.type
        : edge.$container.actor?.ref?.returnType
      if (edge.kind === "onDone") {
        if (type) output = types.resolve(type, !child)
        // Missing declarations already have diagnostics. Only a known child
        // without an output declaration lacks the event.output field.
        else if (!child) output = ["any"]
        if (output) fields.push({ name: "output", type: output })
      } else fields.push({ name: "error", type: ["unknown"] })
    }
    scope.set("event", [{ fields }])

    function checkArms(arms: (MatchArm | ChoiceArm)[], subject: ValueType) {
      for (const arm of arms) {
        const local = new Map(scope)
        bind(arm.pattern, subject, local, types, accept)
        // Bindings from a nested 'is' stay inside that pattern's own where.
        if (arm.whereClause) checkWhere(arm.whereClause, local)
        checkEffect(arm, local, owner, true)
      }
    }

    if (isChoiceState(edge)) {
      choices.push(edge)
      if (!edge.selector.includes(".")) {
        const incoming = facts.triggers.get(edge)
        scope.set(
          "facts",
          incoming ? [...incoming].flatMap((t) => facts.forTrigger(t)) : facts.shared,
        )
      }
      return checkArms(edge.arms, checkChoice(edge, machine, scope.get("ctx")!, types, accept))
    }
    if (isMatchTransitionBody(edge)) {
      const rule = edge.ruleset.ref
      const subject = rule ? selectorResult(rule, types) : ["any"]
      if (rule) checkCoverage(edge, subject, types, accept)
      scope.set("facts", event ? facts.forTrigger(event) : facts.shared)
      return checkArms(edge.arms, subject)
    }
    const checkCalls =
      checkOperations ||
      strictTransitions ||
      isCompletionTransition(edge) ||
      (isInvokeBranch(edge) && !!edge.$container.child)
    if (edge.guard) {
      const full = checkCalls || usesNumericValues(edge.guard)
      for (const call of AstUtils.streamAst(edge.guard).filter(isGuardCall)) {
        const params = call.guard.ref?.params
        call.args.forEach((arg, i) => checkSlot(arg, params?.[i]?.type, scope, full))
      }
    }
    if (isInvokeBranch(edge) && edge.selector) {
      const info = { node: edge, property: "selector" } as const
      if (edge.kind !== "onDone")
        accept("error", "Cannot match onError. Only onDone can match event.output.", info)
      else if (edge.selector !== "event.output")
        accept("error", "Invoke match selector must be event.output.", info)
      else if (!output)
        accept("error", "Cannot match event.output on a child without an output declaration.", info)
      else {
        checkCoverage(edge, output, types, accept)
        checkArms(edge.arms, output)
      }
      return
    }
    checkEffect(edge, scope, owner, checkCalls)
  }

  function checkEffect(edge: Edge, scope: Scope, owner: StateNode, checkCalls: boolean) {
    // 'context' is reserved. A pattern can bind the 'ctx' shorthand.
    const localCtx = scope.get("context")!
    if (!isChoiceArm(edge)) {
      for (const action of edge.actions) checkAction(action, scope, checkCalls)
    }
    const written = new Map<string, ValueType>()
    for (const node of edge.assignments) {
      const field = context.find((f) => f.name === node.name)
      if (!field)
        accept("error", `Unknown context field '${node.name}'.`, { node, property: "name" })
      if (written.has(node.name))
        accept("error", `Duplicate assignment to '${node.name}'.`, { node, property: "name" })
      written.set(node.name, check(node.value, field?.type, scope) ?? ["never"])
    }
    entry.edge(edge, owner, written, (arg, type) => check(arg, type, scope))
    for (const action of edge.actions) {
      for (const node of AstUtils.streamAllContents(action)) {
        if (!isCallOrPathValue(node) || node.isCall || !node.path) continue
        const [root, key] = node.path.split(".")
        if (scope.get(root!) !== localCtx || !key || !written.has(key)) continue
        const hint =
          AstUtils.getContainerOfType(edge, isInvokeBranch)?.kind === "onDone"
            ? "Pass event.output directly or move"
            : "Move"
        accept(
          "warning",
          `'${node.path}' reads the old value before assign. ${hint} the action to the target state's entry to read the new value.`,
          { node, property: "path" },
        )
      }
    }
  }

  entry.initialArgs(machine, checkInitial)
  for (const node of AstUtils.streamAllContents(machine)) {
    if (isCompoundState(node)) entry.declaration(node)
    if (isActionCall(node) && isLifecycleHook(node.$container)) {
      const scope = stateScope(node.$container.$container)
      scope.set("event", (hookPayload ??= mergedEvent()))
      checkAction(node, scope, checkOperations)
    }
    if (isInvoke(node) && node.actor?.ref) {
      const scope = stateScope(node.$container)
      scope.set("event", (hookPayload ??= mergedEvent()))
      const params = node.actor.ref.params
      const full = checkOperations || usesNumericValues(node)
      node.args.forEach((arg, i) => checkSlot(arg, params[i]?.type, scope, full))
    }
    if (isCompoundState(node) || isRegion(node)) entry.initialArgs(node, checkInitial)
    if (
      isDirectTransitionBody(node) ||
      isMatchTransitionBody(node) ||
      isChoiceState(node) ||
      isCompletionTransition(node) ||
      isAfterTransition(node) ||
      isInvokeBranch(node)
    )
      checkEdge(node)
    if (isFinalState(node)) {
      if (node.output) {
        if (node.$container !== machine)
          accept("error", "Only top-level final states can return output.", {
            node,
            property: "output",
          })
        else if (!output)
          accept("error", "Final output requires a machine output declaration.", {
            node,
            property: "output",
          })
        else check(node.output, output.type, runtime)
      } else if (output && node.$container === machine) {
        accept("error", `Final state '${node.name}' must provide output.`, {
          node,
          property: "name",
        })
      }
    }
    if (
      isFieldDecl(node) &&
      node.defaultValue &&
      (checkInit || usesNumericValues(node.defaultValue))
    )
      initialValues.set(node.name, check(node.defaultValue, node.type, init) ?? ["never"])
    if (
      isCallOrPathValue(node) &&
      !node.isCall &&
      (node.path === "input" || node.path?.startsWith("input.")) &&
      referencedTypeName(node) === "input" &&
      !AstUtils.getContainerOfType(node, isRuleArm) &&
      !AstUtils.getContainerOfType(node, isFactDecl) &&
      !childInvoke(node) &&
      !isRoutingValue(node, strictTransitions) &&
      !AstUtils.getContainerOfType(node, isCompletionTransition)
    ) {
      if (AstUtils.getContainerOfType(node, isFieldDecl)) {
        if (!checkInit)
          accept("error", "Declare machine input before reading it.", { node, property: "path" })
      } else {
        // Assignments, target arguments, initials and final outputs are checked
        // with their enclosing expression. Other reads occur in calls or rules.
        const arg = outerValue(node)
        const call = arg.$container
        if (isActionCall(call) && call.kind) continue
        if (
          (isActionCall(call) || isGuardCall(call) || isInvoke(call)) &&
          (checkOperations || usesNumericValues(call))
        )
          continue
        if (isActionCall(call) || isGuardCall(call) || isInvoke(call)) {
          const owner = AstUtils.getContainerOfType(call, isCompoundState)
          const scope = new Map(runtime)
          if (owner?.params.length) scope.set("input", [{ fields: owner.params }])
          const decl = isActionCall(call)
            ? call.action.ref
            : isGuardCall(call)
              ? call.guard.ref
              : call.actor?.ref
          check(node, node === arg ? decl?.params[arg.$containerIndex!]?.type : undefined, scope)
        } else if (!isStateArgument(arg) && !isAssignment(call) && !isFinalState(call)) {
          infer(node, runtime)
        }
      }
    }
  }
  checkChoiceCycles(choices, accept)
  entry.start(machine, initialValues)
}
