import { errorGuards, type Guard } from "../ir/error-guards.js"
import type { ModuleIR } from "../ir/model.js"
import { typeName } from "./types.js"

// Only inline predicates that evaluate their operand exactly once. For
// example, unknown still needs to read a getter, even though it accepts all values.
function singleRead(g: Guard) {
  return (
    g.kind === "literal" ||
    (g.kind === "scalar" &&
      ["string", "number", "boolean", "bigint", "symbol", "undefined", "void"].includes(g.name))
  )
}

function flatError(g: Guard, guards: Map<string, Guard>) {
  if (g.kind !== "object" || !g.noAdt) return
  const fields = []
  for (const field of g.fields) {
    let guard = field.guard
    const seen = new Set<string>()
    while (guard.kind === "ref" && !seen.has(guard.name)) {
      seen.add(guard.name)
      guard = guards.get(guard.name)!
    }
    if (!singleRead(guard)) return
    fields.push({ ...field, guard })
  }
  return { ...g, fields }
}

type Reference = (name: string, subject: string) => string

function predicate(g: Guard, v: string, reference: Reference): string {
  const render = (guard: Guard, value: string) => predicate(guard, value, reference)
  const object = `typeof ${v} === "object" && ${v} !== null`
  switch (g.kind) {
    case "literal":
      return `${v} === ${JSON.stringify(g.value)}`
    case "ref":
      return reference(g.name, v)
    case "union":
      return !g.members.length
        ? "false"
        : "(" + g.members.map((m) => render(m, v)).join(" || ") + ")"
    case "nonNullable":
      return `(${v} != null && ${render(g.inner, v)})`
    case "object": {
      const checks = [object]
      if (g.noAdt) checks.push(`!("_adt" in ${v})`)
      for (const f of g.fields) {
        const key = JSON.stringify(f.name)
        const own = `globalThis.Object.hasOwn(${v}, ${key})`
        const value = `read(${v}, ${key})`
        const test = singleRead(f.guard)
          ? render(f.guard, value)
          : `(($field: unknown) => ${render(f.guard, "$field")})(${value})`
        checks.push(f.optional ? `(!${own} || ${test})` : `${own} && ${test}`)
      }
      return "(" + checks.join(" && ") + ")"
    }
    case "dictionary":
      return `(${object} && globalThis.Object.keys(${v}).every(key => (($item: unknown) => ${render(g.element, "$item")})(read(${v}, key))))`
    case "array":
      return `(globalThis.Array.isArray(${v}) && (($xs: unknown[]) => {
        for (let i = 0; i < $xs.length; i++) {
          const $item = read($xs, globalThis.String(i))
          if (!(${render(g.element, "$item")})) return false
        }
        return true
      })(${v}))`
    case "set":
      return `(${v} instanceof globalThis.Set && (($xs: globalThis.Set<unknown>) => {
        for (const $item of $xs) {
          if (!(${render(g.element, "$item")})) return false
        }
        return true
      })(${v}))`
    case "map":
      return `(${v} instanceof globalThis.Map && (($xs: globalThis.Map<unknown, unknown>) => {
        for (const [$key, $value] of $xs) {
          if (!(${render(g.key, "$key")} && ${render(g.value, "$value")})) return false
        }
        return true
      })(${v}))`
    case "promise":
    case "scalar":
      switch (g.name) {
        case "never":
          return "false"
        case "any":
        case "unknown":
          return "true"
        case "void":
          return `${v} === undefined`
        case "object":
          return "(" + object + ")"
        case "Date":
        case "RegExp":
        case "Error":
        case "Promise":
          return `${v} instanceof globalThis.${g.name}`
        case "PromiseLike":
          return `(${object} && typeof read(${v}, "then") === "function")`
        default:
          return `typeof ${v} === "${g.name}"`
      }
  }
}

export function emitErrorGuards(ir: ModuleIR, sharedReads: boolean) {
  const guards = errorGuards(ir.types, ir.machines)
  if (!guards.size && !sharedReads) return []
  const tag = `function $matchTag<T>(v: unknown, _guard: (v: unknown) => v is T, read: globalThis.ReturnType<typeof $patternReads>, tag: string, owner?: string): v is T {
  return typeof v === "object" && v !== null && "_tag" in v && read(v,"_tag") === tag &&
    (owner === undefined ? !("_adt" in v) : "_adt" in v && read(v,"_adt") === owner)
}`
  const fields = `function $patternReads() {
  const cache = /*#__PURE__*/ new globalThis.WeakMap<object, globalThis.Map<string, unknown>>()
  return function read<T extends object,K extends string>(obj:T,key:K): K extends keyof T ? T[K] : unknown {
    let fields = cache.get(obj)
    if (!fields) cache.set(obj, (fields = /*#__PURE__*/ new globalThis.Map<string, unknown>()))
    if (!fields.has(key)) fields.set(key, globalThis.Reflect.get(obj,key))
    return fields.get(key) as K extends keyof T ? T[K] : unknown
  }
}`
  const errors = new Set<string>()
  for (const type of ir.types) if (type.kind === "error") errors.add(type.name)
  for (const m of ir.machines)
    for (const type of m.types) if (type.kind === "error") errors.add(typeName(type.name, m))
  const flat = new Map<string, Guard>()
  for (const name of errors) {
    const shape = flatError(guards.get(name)!, guards)
    if (shape) flat.set(name, shape)
  }
  // Walk only references still used after resolving scalar aliases. A nested
  // guard shares the caller's first read even if it cannot itself recurse.
  const pending = new Set(errors)
  const reference: Reference = (name, v) => {
    pending.add(name)
    return `$is$${name}(${v}, read${flat.has(name) ? "" : ", active"})`
  }
  const result = []
  if (sharedReads) result.push(tag)
  if (sharedReads || errors.size > flat.size) result.push(fields)
  for (const name of pending) {
    const simple = flat.get(name)
    const test = predicate(simple ?? guards.get(name)!, "v", reference)
    const type = errors.has(name) ? `v is ${name}` : "boolean"
    if (simple) {
      result.push(`function $is$${name}(v: unknown, read: (obj: object, key: string) => unknown = globalThis.Reflect.get): ${type} {
  return ${test}
}`)
      continue
    }
    result.push(`function $is$${name}(v: unknown, read = /*#__PURE__*/ $patternReads(), active = /*#__PURE__*/ new globalThis.Map<string, globalThis.Set<unknown>>()): ${type} {
  const path = active.get("${name}") ?? /*#__PURE__*/ new globalThis.Set<unknown>()
  if (path.has(v)) return true
  active.set("${name}", path)
  path.add(v)
  const result = ${test}
  path.delete(v)
  return result
}`)
  }
  return result
}
