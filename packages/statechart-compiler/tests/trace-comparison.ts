import type { LiveRuleEvaluation } from "../src/browser.js"

// Only the interpreter reports machine, source lines and execution step counts.
export function comparable({ ruleset, strategy, value, facts, matchedArms }: LiveRuleEvaluation) {
  return {
    ruleset,
    strategy,
    value,
    facts,
    matchedArms: matchedArms.map(({ armIndex, ruleId, wildcard, bindings, result }) => ({
      armIndex,
      ruleId,
      wildcard,
      bindings,
      result,
    })),
  }
}
