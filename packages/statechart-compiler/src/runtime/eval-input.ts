import type { LiveEvalInput } from "./live-types.js"

// CLI and MCP share the JSON envelope. Dispatch by key presence so that
// false, 0 and null remain valid argument values where the model allows them.
function ruleArgumentError(input: object, ruleset?: string): string | undefined {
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

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// The transport must already have decoded the input. Only the CLI can read @files.
export function parseEvalInput(
  raw: unknown,
  ruleset?: string,
): { ok: true; input: LiveEvalInput } | { ok: false; error: string } {
  if (!isRecord(raw))
    return {
      ok: false,
      error:
        "Input JSON must be an object with context, event and optional arg (single) or args (batch).",
    }
  const unknownKeys = Object.keys(raw).filter(
    (key) => !["context", "event", "arg", "args"].includes(key),
  )
  if (unknownKeys.length > 0) {
    return {
      ok: false,
      error: `Unknown top-level input keys: ${unknownKeys.map((key) => JSON.stringify(key)).join(", ")}. Use "context", "event", "arg" or "args".${unknownKeys.includes("ctx") ? ' Use "context" instead of "ctx".' : ""}`,
    }
  }
  const error = ruleArgumentError(raw, ruleset)
  if (error) return { ok: false, error }
  const { context = {}, event, args } = raw
  if (!isRecord(context) || (event !== undefined && !isRecord(event)))
    return { ok: false, error: "'context' and 'event' fields in input JSON must be plain objects." }
  if (args !== undefined && !isRecord(args))
    return { ok: false, error: "'args' must be an object keyed by ruleset name." }
  return {
    ok: true,
    input: {
      context,
      ...(event !== undefined && { event }),
      ...(Object.hasOwn(raw, "arg") && { arg: raw.arg }),
      ...(args && { args }),
    },
  }
}
