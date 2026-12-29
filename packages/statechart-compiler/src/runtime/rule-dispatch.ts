// Shared verbatim with standalone ./rules output. No imports or target-specific tags.
export type $SkippedRule = {
  status: "skipped"
  reason: "missing-event" | "domain-mismatch"
  expected: readonly string[]
  actual: string | null
}

// Keep the base lookup removable when an entry only imports a constructor.
const $InputBase = /*#__PURE__*/ (() => globalThis.TypeError)()
export class $RuleInputError extends $InputBase {
  readonly code = "rule-input" as const
  readonly rule: string | null
  readonly expected: readonly string[]
  readonly actual: string | null
  readonly path: string
  constructor(
    rule: string | null,
    expected: readonly string[],
    actual: string | null,
    path: string,
    reason: string,
  ) {
    super((rule ? "Ruleset '" + rule + "': " : "") + reason + " at " + path)
    this.name = "RuleInputError"
    this.rule = rule
    this.expected = [...expected]
    this.actual = actual
    this.path = path
  }
}

export function $failedReport(error: unknown) {
  return {
    ok: false as const,
    results: {},
    skipped: {},
    facts: {},
    error: error instanceof globalThis.Error ? error.message : globalThis.String(error),
    ...(error instanceof $RuleInputError && { inputError: error }),
  }
}

// Dispatch uses the full public key. Payload validation uses the raw
// business tag. Ordinary inputs have the same key and tag.
export interface $RuleEvent {
  event: object | undefined
  option?: object | undefined
  tag: string | null
  key: string | null
  path: string
}

export function $readEvent(event: object | undefined): $RuleEvent {
  const value: unknown =
    event && !globalThis.Array.isArray(event) && globalThis.Object.hasOwn(event, "type")
      ? globalThis.Reflect.get(event, "type")
      : undefined
  const tag = typeof value === "string" ? value : null
  return { event, tag, key: tag, path: "event.type" }
}

export function $dispatch<I extends { context: object; event?: object }>(
  input: I,
  events: readonly string[],
  domains: readonly (readonly [string, readonly string[] | null])[],
  single?: string,
  readEvent: (
    input: object | undefined,
    rule: string | null,
    expected: readonly string[],
  ) => $RuleEvent = $readEvent,
) {
  const selected = single === undefined ? domains : domains.filter(([name]) => name === single)
  if (single !== undefined && !selected.length)
    throw new $RuleInputError(single, [], null, "ruleset", "Unknown ruleset '" + single + "'")
  const expected = single === undefined ? events : (selected[0]?.[1] ?? events)
  const context = input?.context
  if (!context || typeof context !== "object" || globalThis.Array.isArray(context))
    throw new $RuleInputError(
      single ?? null,
      expected,
      null,
      "context",
      "Expected a context record",
    )
  const provided = globalThis.Object.hasOwn(input, "event")
  const source = readEvent(provided ? input.event : undefined, single ?? null, expected)
  const { key, tag, path } = source
  if (provided && (!key || (tag && !events.includes(tag))))
    throw new $RuleInputError(
      single ?? null,
      expected,
      key,
      path,
      "Expected a public event, got " + (tag ?? "no valid tag"),
    )
  const skipped: globalThis.Record<string, $SkippedRule> = {}
  const active: string[] = []
  let consumer: string | undefined
  for (const [name, domain] of selected) {
    if (!domain || (key && domain.includes(key))) {
      active.push(name)
      if (domain) consumer ??= name
    } else if (single !== undefined) {
      throw new $RuleInputError(
        name,
        domain,
        key,
        tag ? path : "event",
        "Expected " + domain.join(" | ") + ", got " + (key ?? "no event"),
      )
    } else {
      globalThis.Object.defineProperty(skipped, name, {
        enumerable: true,
        value: {
          status: "skipped",
          reason: key ? "domain-mismatch" : "missing-event",
          expected: [...domain],
          actual: key,
        },
      })
    }
  }
  return { context: context as I["context"], ...source, active, skipped, consumer }
}
