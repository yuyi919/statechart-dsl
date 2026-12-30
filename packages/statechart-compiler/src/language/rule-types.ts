import { AstUtils } from "langium"
import { ruleItemType } from "./ruleset-result.js"
import { collectMachineFacts } from "./facts-utils.js"
import { constructors } from "./constructors.js"
import { groupValue } from "./numeric.js"
import { variants, builtinVariant } from "./builtin-adt.js"
import { referencedTypeName, resolveCall } from "./module-symbols.js"
import { ValueTypes, type ValueType } from "./value-types.js"
import {
  isCallOrPathValue,
  isGroup,
  type LifecycleHook,
  type Machine,
  type RuleExpr,
  type TopLevelDecl,
  type ValueExpr,
} from "./generated/ast.js"

export interface TypeRegistry {
  readonly constructors: ReadonlyMap<string, { owner: string; params: readonly { name: string }[] }>
  readonly requiredPaths: ReadonlyMap<ValueExpr, string>
  readonly expectedPaths: ReadonlyMap<ValueExpr, ValueType>
}

// Index the required reads once. The same spelling in a fact, condition or
// another arm can have different requirements, so key by expression identity.
export function buildTypeRegistry(
  machine: Machine,
  decls: TopLevelDecl[],
  hooks: readonly LifecycleHook[] = [],
): TypeRegistry {
  const types = new ValueTypes(new Map(decls.map((d) => [d.name, d])))
  const index = new Map(decls.flatMap(constructors).map((c) => [c.name, c]))
  const runtime = new Map<string, { owner: string; params: readonly { name: string }[] }>(index)
  for (const { owner, tag, payload } of variants) {
    if (!types.declarations.has(owner))
      runtime.set(owner + "." + tag, { owner, params: payload ? [{ name: payload.field }] : [] })
  }

  const requiredPaths = new Map<ValueExpr, string>()
  const expectedPaths = new Map<ValueExpr, ValueType>()
  function visit(expr: ValueExpr, ruleId: string, expected?: ValueType) {
    if (isGroup(expr)) {
      const value = groupValue(expr)
      if (value) visit(value, ruleId, expected)
      return
    }
    if (!isCallOrPathValue(expr)) return
    if (!expr.isCall) {
      if (!expected || referencedTypeName(expr)) return
      expectedPaths.set(expr, expected)
      if (!types.accepts(expected, ["undefined"]))
        requiredPaths.set(expr, `Missing required value: ${ruleId} ${expr.path}`)
      return
    }
    // Even when the whole result is optional, each typed parameter
    // has its own declaration, including those in nested calls.
    const ctor = index.get(expr.path)
    const target = resolveCall(expr)
    const variant = !ctor && builtinVariant(expr.path)
    // A branch that accepts the whole object imposes no payload contract.
    const payload =
      variant && expected && !expected.some((t) => t === "unknown" || t === "any" || t === "object")
        ? types.payload(expected, variant)
        : undefined
    expr.args.forEach((arg, i) => {
      const type = (target?.kind === "predicate" ? target.decl : ctor)?.params[i]?.type
      visit(arg, ruleId, type ? types.resolve(type) : payload)
    })
  }

  // In predicates, facts and conditions only a nested call signature can require a value.
  function visitCalls(expr: RuleExpr, label: string) {
    for (const node of AstUtils.streamAllContents(expr))
      if (isCallOrPathValue(node) && node.isCall && !isCallOrPathValue(node.$container))
        visit(node, label)
  }
  for (const predicate of machine.predicates)
    if (predicate.body) visitCalls(predicate.body, machine.name)
  for (const fact of collectMachineFacts(machine)) visitCalls(fact.expr, machine.name)
  for (const rule of machine.rulesets) {
    const expected = ruleItemType(rule, types)
    rule.arms.forEach((arm, index) => {
      const ruleId = `${rule.name}#${index}`
      if (arm.condition) visitCalls(arm.condition, ruleId)
      if (arm.whereClause) visitCalls(arm.whereClause, ruleId)
      if (arm.result) visit(arm.result, ruleId, expected)
    })
  }
  // Only whole-machine replay executes hooks. Mirror the emitter's typedValue
  // checks, including constructor arguments, without changing rule-only scopes.
  for (const hook of hooks) {
    for (const call of hook.actions) {
      if (call.kind) continue
      const slot = call.action.ref
      if (!slot) continue
      call.args.forEach((arg, i) => {
        const expected = slot.params[i]?.type
        visit(arg, `${machine.name}.${slot.name}`, expected && types.resolve(expected))
      })
    }
  }
  return { constructors: runtime, requiredPaths, expectedPaths }
}
