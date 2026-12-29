import { AstUtils, type AstNode } from "langium"
import { requireExplicitHost } from "./predicates.js"
import { resolveConstructor } from "./constructors.js"
import {
  isActionCall,
  isCallOrPathValue,
  isEventsSection,
  isGuardCall,
  isPureGuardCall,
  isRulesetGuard,
  isInternalEventsSection,
  isInvoke,
  isLifecycleHook,
  type ActionCall,
  type Guard,
  type StateNode,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"
import type { ValidationPolicy } from "./machine-analysis.js"
import { outerValue, type Scope, type ValueChecks } from "./value-scope.js"
import type { ValueType } from "./value-types.js"

export function createCallChecks(
  values: ValueChecks,
  policy: ValidationPolicy,
  stateScope: (owner: StateNode) => Scope,
) {
  const { machine, types, facts, check, checkAssignment } = values
  const { checkOperations, usesCheckedValues } = policy
  const ruleEvent = facts.event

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
    // A direct state input argument is handled by checkInputRead. Entry/exit and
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
    const full = strict || !!action.kind || usesCheckedValues(action)
    action.args.forEach((arg, i) => checkSlot(arg, params?.[i]?.type, scope, full))
  }

  function checkGuard(guard: Guard, scope: Scope, strict: boolean) {
    const full = strict || usesCheckedValues(guard)
    for (const call of AstUtils.streamAst(guard)) {
      if (isRulesetGuard(call)) values.checkRuleArgument(call.ruleset.ref, call.args, scope)
      if (isPureGuardCall(call) && !requireExplicitHost(machine, call, values.accept))
        values.checkCall(call, scope)
      if (!isGuardCall(call)) continue
      const decl = call.guard.ref
      call.args.forEach((arg, i) => {
        const expected = decl?.params[i]?.type
        if (!decl?.body) return checkSlot(arg, expected, scope, full)
        const actual = check(arg, undefined, scope)
        if (actual && expected) checkAssignment(arg, actual, expected, "guard-argument-type")
      })
    }
  }

  function checkLifecycle(node: AstNode) {
    if (isActionCall(node) && isLifecycleHook(node.$container)) {
      const scope = stateScope(node.$container.$container)
      scope.set("event", (hookPayload ??= mergedEvent()))
      checkAction(node, scope, checkOperations)
    }
    if (isInvoke(node) && node.actor?.ref) {
      const scope = stateScope(node.$container)
      scope.set("event", (hookPayload ??= mergedEvent()))
      const params = node.actor.ref.params
      const full = checkOperations || usesCheckedValues(node)
      node.args.forEach((arg, i) => checkSlot(arg, params[i]?.type, scope, full))
    }
  }

  return { checkAction, checkGuard, checkLifecycle }
}
