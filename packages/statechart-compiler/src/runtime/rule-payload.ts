import { $RuleInputError } from "./rule-dispatch.js"

interface $InputField {
  name: string
  optional?: boolean
  guard: $InputShape
}
export type $InputShape =
  | { kind: "ref"; name: string }
  | { kind: "scalar"; name: string }
  | { kind: "literal"; value: string | number | boolean | null }
  | { kind: "union"; members: $InputShape[] }
  | { kind: "object"; fields: $InputField[]; noAdt?: boolean }
  | { kind: "array" | "set" | "dictionary"; element: $InputShape; readonly?: boolean }
  | { kind: "map"; key: $InputShape; value: $InputShape; readonly?: boolean }
  | { kind: "nonNullable"; inner: $InputShape }
  | { kind: "promise"; name: string; inner: $InputShape }

// Only inspect declared keys. Union alternatives reuse the same reads, including
// reads made by a rejected alternative. No traversal below unknown or any.
export function $payloadReader(
  shapes: globalThis.Record<string, $InputShape>,
  event: object | undefined,
  tag: string | null,
  option?: object,
  actual = tag,
) {
  const cache = new globalThis.WeakMap<object, globalThis.Map<string, unknown>>()
  // The discriminator was already read by $dispatch. An argument might alias this event.
  if (event && tag) cache.set(event, new globalThis.Map([["type", tag]]))
  if (option)
    cache.set(
      option,
      new globalThis.Map<string, unknown>([
        ["_adt", "Option"],
        ["_tag", event ? "Some" : "None"],
        ...(event ? [["value", event] as const] : []),
      ]),
    )
  const active = new globalThis.Map<string, globalThis.Map<object, object>>()
  function read(obj: object, key: string): unknown {
    let fields = cache.get(obj)
    if (!fields) cache.set(obj, (fields = new globalThis.Map()))
    if (!fields.has(key)) fields.set(key, globalThis.Reflect.get(obj, key))
    return fields.get(key)
  }
  const invalid = globalThis.Symbol()
  let failure = "event"
  // A different variant's longer discriminator name must not obscure the
  // payload field reached after the correct tag was matched.
  let best = 0
  function fail(path: string) {
    const score =
      2 * (path.split(".").length + path.split("[").length) - (path.endsWith("._tag") ? 1 : 0)
    if (score > best) {
      best = score
      failure = path
    }
    return invalid
  }
  // Different declared views of the same object may expose different
  // fields. Equality still compares the caller's identities, also across ctx.
  const origins = new globalThis.WeakMap<object, object>()
  function original(value: unknown) {
    return typeof value === "object" && value !== null ? (origins.get(value) ?? value) : value
  }
  function copy(g: $InputShape, v: unknown, path: string): unknown {
    const result = visit(g, v, path)
    if (result !== v && result && typeof result === "object" && v && typeof v === "object")
      origins.set(result, v)
    return result
  }
  // A successful alternative validates an open record, it does not select a
  // closed representation. A pattern can still query keys declared by another
  // member. Follow the schema, never the input's enumerable keys. Extra getters
  // stay lazy and share the validation cache, even for nested or aliased rows.
  const exposed = new globalThis.WeakMap<object, globalThis.Set<$InputShape>>()
  function expose(g: $InputShape, raw: unknown, view: unknown, enumerable = true) {
    if (!raw || !view || raw === view || typeof raw !== "object" || typeof view !== "object") return
    const seen = exposed.get(view) ?? new globalThis.Set<$InputShape>()
    if (seen.has(g)) return
    seen.add(g)
    exposed.set(view, seen)
    if (g.kind === "ref") expose(shapes[g.name]!, raw, view, enumerable)
    else if (g.kind === "union")
      for (const member of g.members) expose(member, raw, view, enumerable)
    else if (g.kind === "nonNullable") expose(g.inner, raw, view, enumerable)
    else if (g.kind === "array" && globalThis.Array.isArray(view)) {
      for (let i = 0; i < view.length; i++)
        expose(g.element, read(raw, globalThis.String(i)), view[i], enumerable)
    } else if (g.kind === "object" && !globalThis.Array.isArray(view) && !("_tag" in view)) {
      for (const { name, guard } of g.fields) {
        const field = globalThis.Object.getOwnPropertyDescriptor(view, name)
        if (field) {
          if ("value" in field && field.value && typeof field.value === "object")
            expose(guard, read(raw, name), field.value, enumerable)
        } else if (globalThis.Object.hasOwn(raw, name)) {
          globalThis.Object.defineProperty(view, name, {
            enumerable,
            get: () => read(raw, name),
          })
        }
      }
    }
  }
  function visit(g: $InputShape, v: unknown, path: string): unknown {
    const record = typeof v === "object" && v !== null
    switch (g.kind) {
      case "literal":
        if (v === g.value) return v
        break
      case "ref": {
        const shape = shapes[g.name]!
        if (!record) return copy(shape, v, path)
        const seen = active.get(g.name) ?? new globalThis.Map<object, object>()
        if (seen.has(v)) return seen.get(v)
        const slot: object = globalThis.Array.isArray(v) ? [] : {}
        active.set(g.name, seen)
        seen.set(v, slot)
        const result = copy(shape, v, path)
        seen.delete(v)
        if (
          result === invalid ||
          result === v ||
          !result ||
          typeof result !== "object" ||
          result instanceof globalThis.Set ||
          result instanceof globalThis.Map
        )
          return result
        globalThis.Object.defineProperties(
          slot,
          globalThis.Object.getOwnPropertyDescriptors(result),
        )
        return slot
      }
      case "union": {
        const previous = failure
        const score = best
        for (const m of g.members) {
          const candidate = copy(m, v, path)
          if (candidate !== invalid) {
            failure = previous
            best = score
            if (g.members.length > 1) expose(g, v, candidate)
            return candidate
          }
        }
        break
      }
      case "nonNullable":
        if (v != null) return copy(g.inner, v, path)
        break
      case "object":
      case "dictionary": {
        if (
          !record ||
          globalThis.Array.isArray(v) ||
          (g.kind === "object" && g.noAdt && "_adt" in v)
        )
          break
        const entries: [string, unknown][] = []
        const fields: $InputField[] =
          g.kind === "object"
            ? g.fields
            : globalThis.Object.keys(v).map((name) => ({ name, guard: g.element }))
        for (const { name, optional, guard } of fields) {
          const next = path + "." + name
          if (!globalThis.Object.hasOwn(v, name)) {
            if (optional) continue
            return fail(next)
          }
          const raw = read(v, name)
          const field = optional && raw === undefined ? undefined : copy(guard, raw, next)
          if (field === invalid) return invalid
          entries.push([name, field])
        }
        // Preserve the reference identity of immutable nullary data values.
        if (
          fields.length === 2 &&
          fields[0]?.name === "_tag" &&
          fields[1]?.name === "_adt" &&
          globalThis.Object.isFrozen(v)
        )
          return v
        return globalThis.Object.fromEntries(entries)
      }
      case "array":
        if (globalThis.Array.isArray(v)) {
          const result: unknown[] = []
          for (let i = 0; i < v.length; i++) {
            const item = copy(g.element, read(v, globalThis.String(i)), path + "[" + i + "]")
            if (item === invalid) return invalid
            result.push(item)
          }
          return result
        }
        break
      case "set":
        if (v instanceof globalThis.Set) {
          const result = new globalThis.Set<unknown>()
          for (const item of v) {
            const x = copy(g.element, item, path + "[]")
            if (x === invalid) return invalid
            result.add(x)
          }
          return result
        }
        break
      case "map":
        if (v instanceof globalThis.Map) {
          const result = new globalThis.Map<unknown, unknown>()
          for (const [key, item] of v) {
            const k = copy(g.key, key, path + ".key")
            if (k === invalid) return invalid
            const x = copy(g.value, item, path + ".value")
            if (x === invalid) return invalid
            result.set(k, x)
          }
          return result
        }
        break
      case "promise":
      case "scalar":
        switch (g.name) {
          case "unknown":
          case "any":
            return v
          case "object":
            if (record) return v
            break
          case "number":
            if (typeof v === "number" && globalThis.Number.isFinite(v)) return v === 0 ? 0 : v
            break
          case "void":
          case "undefined":
            if (v === undefined) return v
            break
          case "Date":
            if (v instanceof globalThis.Date) return v
            break
          case "RegExp":
            if (v instanceof globalThis.RegExp) return v
            break
          case "Error":
            if (v instanceof globalThis.Error) return v
            break
          case "Promise":
            if (v instanceof globalThis.Promise) return v
            break
          case "PromiseLike":
            if (record && typeof read(v, "then") === "function") return v
            break
          default:
            if (typeof v === g.name) return v
        }
    }
    return fail(path)
  }
  function capture(
    key: string,
    raw: unknown,
    path: string,
    rule: string | null,
    expected: readonly string[],
  ) {
    best = 0
    failure = path
    const result = copy(shapes[key]!, raw, path)
    if (result === invalid)
      throw new $RuleInputError(
        rule,
        expected,
        actual,
        failure,
        "Invalid or missing required value for " + (path === "event" ? tag : path),
      )
    return result
  }
  function readEvent(
    rule: string | null,
    expected: readonly string[],
    unions?: readonly (readonly string[])[],
  ) {
    if (!event || !tag) return
    const payload = capture("event." + tag, event, option ? "event.value" : "event", rule, expected)
    const value = { type: tag, ...(payload as object) }
    // The actual tag alone validates the payload. Other public members
    // only supply lazy pattern keys, invisible to trace serialization.
    if (option && unions)
      for (const group of unions)
        if (group.includes(tag))
          for (const other of group)
            if (other !== tag) expose(shapes["event." + other]!, event, value, false)
    origins.set(value, event)
    return value
  }
  return { readEvent, original, read, capture }
}
