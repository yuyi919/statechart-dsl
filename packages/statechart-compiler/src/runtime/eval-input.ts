// CLI and MCP share the JSON envelope. Dispatch by key presence so that
// false, 0 and null remain valid argument values where the model allows them.
export function ruleArgumentError(input: object, ruleset?: string): string | undefined {
  if (ruleset !== undefined && !ruleset.trim())
    return "'ruleset' must be a non-empty name. Omit it for batch evaluation."
  const arg = Object.hasOwn(input, "arg")
  const args = Object.hasOwn(input, "args")
  if (arg && args) return "Cannot provide both 'arg' and 'args' in the same input."
  if (ruleset === undefined && arg)
    return "Batch evaluation uses 'args' keyed by ruleset name. Remove 'arg' or select a ruleset."
  if (ruleset !== undefined && args)
    return "Single ruleset evaluation uses 'arg'. Remove 'args' or omit the ruleset name."
}
