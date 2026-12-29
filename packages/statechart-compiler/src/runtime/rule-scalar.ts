import { $RuleInputError } from "./rule-dispatch.js"

// A complete snapshot of a flat payload needs neither graph traversal nor
// a field cache. Each declared parameter is unique and read exactly once.
export function $scalarEvent(
  event: object,
  tag: string,
  shapes: globalThis.Record<string, readonly (readonly [string, string])[]>,
  rule: string | null,
  expected: readonly string[],
  actual: string | null = tag,
) {
  const entries: [string, unknown][] = [["type", tag]]
  for (const [name, type] of shapes[tag]!) {
    const present = globalThis.Object.hasOwn(event, name)
    const value: unknown = present ? globalThis.Reflect.get(event, name) : undefined
    if (
      !present ||
      (type !== "any" && type !== "unknown" && typeof value !== type) ||
      (type === "number" && !globalThis.Number.isFinite(value))
    )
      throw new $RuleInputError(
        rule,
        expected,
        actual,
        (actual === tag ? "event." : "event.value.") + name,
        "Invalid or missing required value for " + tag,
      )
    entries.push([name, type === "number" && value === 0 ? 0 : value])
  }
  return globalThis.Object.fromEntries(entries)
}
