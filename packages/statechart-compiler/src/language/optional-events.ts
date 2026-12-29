import type { ValidationAcceptor } from "langium"
import { bindingName } from "./constructors.js"
import {
  isCallOrPathValue,
  isConstructorPattern,
  isPositionalPatternArg,
  isWildcardPattern,
  type RuleArm,
  type RulesetDecl,
  type ValueExpr,
} from "./generated/ast.js"

export function optionalArgument(arg?: ValueExpr) {
  if (!isCallOrPathValue(arg)) return
  if (arg.path === "Option.None" && !arg.isCall) return "none"
  if (arg.path === "Option.Some" && arg.isCall && arg.args.length === 1) return "some"
}

export function eventCase(arm: RuleArm) {
  const p = arm.eventPattern
  if (!isConstructorPattern(p)) return
  if (p.name === "None" && !p.called) return { tag: "None" } as const
  if (p.name === "Some" && p.args.length === 1 && isPositionalPatternArg(p.args[0]))
    return { tag: "Some", inner: p.args[0].pattern } as const
}

export function totalSome(arm: RuleArm) {
  const inner = eventCase(arm)?.inner
  return (
    !arm.whereClause &&
    (isWildcardPattern(inner) || (isConstructorPattern(inner) && !!bindingName(inner)))
  )
}

export function hasRuleFallback(rule: RulesetDecl) {
  if (!rule.domain?.wrapper) return rule.arms.some((a) => a.wildcard)
  return (
    rule.arms.some(totalSome) &&
    rule.arms.some((a) => eventCase(a)?.tag === "None" && !a.whereClause)
  )
}

export function checkEventCases(rule: RulesetDecl, accept: ValidationAcceptor) {
  let some = false
  let none = false
  const first = !rule.strategy || rule.strategy === "first"
  for (const arm of rule.arms) {
    const node = arm.eventPattern ?? arm
    const head = eventCase(arm)
    if (!head) {
      accept(
        "error",
        "An optional event arm must start with Some(pattern) or None. A wildcard cannot handle absence.",
        { node, code: "optional-event-pattern" },
      )
    } else if (head.tag === "None") {
      if (arm.whereClause || none)
        accept("error", "Write exactly one unguarded None arm for explicit absence.", {
          node: arm.whereClause ?? node,
          code: "optional-event-none",
        })
      none = true
    } else {
      if (first && some)
        accept("warning", "Unreachable Some arm after a total Some pattern.", {
          node,
          code: "unreachable-rule-arm",
        })
      some ||= totalSome(arm)
    }
  }
  const at = { node: rule, property: "name" } as const
  if (!none)
    accept("error", "An optional event domain requires an explicit, unguarded None arm.", {
      ...at,
      code: "optional-event-none",
    })
  if (!some && first)
    accept("error", "Cover present events with an unguarded Some(_) or Some(binding) arm.", {
      ...at,
      code: "optional-event-some",
    })
  if (!some && rule.strategy === "max")
    accept(
      "warning",
      "An unmatched present event returns 0. Confirm that 0 is intended or cover present events explicitly.",
      { ...at, code: "max-without-fallback" },
    )
}
