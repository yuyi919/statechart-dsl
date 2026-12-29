import { $RuleInputError } from "./rule-dispatch.js"

// Used only by machines with a publicly callable optional domain. Read the
// envelope once, before the dispatcher looks at the inner tag or any payload.
export function $readOption(option: object, rule: string | null, expected: readonly string[]) {
  // Even a raw event may declare fields named _tag or value.
  if (
    typeof option !== "object" ||
    globalThis.Array.isArray(option) ||
    globalThis.Object.hasOwn(option, "type")
  )
    return
  function invalid(path: string, reason: string): never {
    throw new $RuleInputError(rule, expected, null, path, reason)
  }
  const has = (name: string) => globalThis.Object.hasOwn(option, name)
  if (!has("_adt") || globalThis.Reflect.get(option, "_adt") !== "Option")
    invalid("event._adt", "Expected an explicit Option")
  const tag: unknown = has("_tag") && globalThis.Reflect.get(option, "_tag")
  if (tag === "None") {
    if (has("value")) invalid("event.value", "Option.None cannot carry a value")
    return { value: undefined }
  }
  if (tag !== "Some") invalid("event._tag", "Expected Some or None")
  const event: unknown = has("value") && globalThis.Reflect.get(option, "value")
  if (!event || typeof event !== "object" || globalThis.Array.isArray(event))
    return invalid("event.value", "Expected a business event inside Option.Some")
  return { value: event }
}

// A skipped Some has a raw event but no snapshot. It must not turn into
// None. Equality compares the caller's identities, including the envelope.
export function $optionFrame<T extends object, N extends object>(
  envelope: object | undefined,
  raw: object | undefined,
  snapshot: T | undefined,
  none: N,
  origin?: (v: unknown) => unknown,
) {
  const option =
    envelope && !raw
      ? none
      : envelope && snapshot
        ? ({ _adt: "Option", _tag: "Some", value: snapshot } as const)
        : undefined
  function original(v: unknown) {
    if (option && v === option) return envelope
    if (envelope && snapshot && v === snapshot) return raw
    return origin ? origin(v) : v
  }
  return { option, original }
}
