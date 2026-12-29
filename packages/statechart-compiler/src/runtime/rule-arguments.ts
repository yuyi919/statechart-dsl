import { $RuleInputError } from "./rule-dispatch.js"

type $ArgumentSource =
  | {
      read(obj: object, key: string): unknown
      capture(
        key: string,
        raw: unknown,
        path: string,
        rule: string,
        expected: readonly string[],
      ): unknown
    }
  | { option?: object | undefined; event?: object | undefined; snapshot?: object | undefined }

// Read only arguments consumed by this dispatch. Do not enumerate the caller's
// object, inspect a skipped getter, or publish partial results after a failure.
export function $readArguments(
  input: object,
  single: string | undefined,
  active: readonly string[],
  domains: readonly (readonly [string, readonly string[] | null])[],
  tag: string | null,
  shapes: globalThis.Record<string, unknown>,
  source: $ArgumentSource,
) {
  const entries: [string, unknown][] = []
  function read(obj: object, key: string) {
    if ("read" in source) return source.read(obj, key)
    // A flat argument map can itself be the event supplied by the caller.
    if (obj === source.option) {
      if (key === "_adt") return "Option"
      if (key === "_tag") return source.event ? "Some" : "None"
      if (key === "value") return source.event
    }
    const cached =
      obj === source.event && source.snapshot && globalThis.Object.hasOwn(source.snapshot, key)
    return globalThis.Reflect.get(cached ? source.snapshot! : obj, key)
  }
  let batch: unknown
  for (const name of active) {
    const key = "arg." + name
    if (!globalThis.Object.hasOwn(shapes, key)) continue
    const expected = domains.find(([id]) => id === name)?.[1] ?? []
    const path = single === undefined ? "args." + name : "arg"
    const field = single === undefined ? name : "arg"
    if (single === undefined && !entries.length && globalThis.Object.hasOwn(input, "args"))
      batch = read(input, "args")
    const owner = single !== undefined ? input : batch
    if (
      !owner ||
      typeof owner !== "object" ||
      globalThis.Array.isArray(owner) ||
      !globalThis.Object.hasOwn(owner, field)
    )
      throw new $RuleInputError(name, expected, tag, path, "Missing required business argument")
    const raw: unknown = read(owner, field)
    if ("capture" in source) {
      entries.push([name, source.capture(key, raw, path, name, expected)])
      continue
    }
    if (typeof raw !== shapes[key] || (typeof raw === "number" && !globalThis.Number.isFinite(raw)))
      throw new $RuleInputError(
        name,
        expected,
        tag,
        path,
        "Invalid or missing required value for " + path,
      )
    entries.push([name, raw === 0 ? 0 : raw])
  }
  return globalThis.Object.fromEntries(entries)
}
