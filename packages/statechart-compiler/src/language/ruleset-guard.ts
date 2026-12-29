import type { ValidationAcceptor } from "langium"
import type { RulesetDecl, RulesetGuard } from "./generated/ast.js"
import { rulesetReturnType } from "./ruleset-result.js"
import { hasRuleFallback } from "./optional-events.js"
import type { ValueTypes } from "./value-types.js"

function* guardErrors(rule: RulesetDecl, types: ValueTypes) {
  const label = `Guard ruleset '${rule.name}'`
  if (rule.strategy && rule.strategy !== "first") yield `${label} requires strategy 'first'.`
  if (rule.failure) yield `${label} cannot declare 'fails'.`

  // Resolve aliases at their declaration sites. Assignability alone would
  // also admit 'any', 'never' and individual literal types.
  const result = types.resolve(rulesetReturnType(rule))
  const boolean =
    result.includes("boolean") || (result.includes("true") && result.includes("false"))
  if (!boolean || result.some((t) => t !== "boolean" && t !== "true" && t !== "false"))
    yield `${label} must return 'boolean'.`
  if (!hasRuleFallback(rule))
    yield rule.domain?.wrapper
      ? `${label} needs unguarded Some and None coverage.`
      : `${label} needs an explicit wildcard '_' fallback.`
}

export function isEligibleRulesetGuard(rule: RulesetDecl, types: ValueTypes): boolean {
  return !!guardErrors(rule, types).next().done
}

export function checkRulesetGuard(
  node: RulesetGuard,
  types: ValueTypes,
  accept: ValidationAcceptor,
) {
  const rule = node.ruleset?.ref
  if (!rule) return
  for (const message of guardErrors(rule, types))
    accept("error", message, { node, property: "ruleset", code: "invalid-ruleset-guard" })
}
