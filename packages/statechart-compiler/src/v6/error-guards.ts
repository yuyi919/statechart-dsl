import { errorGuards, type Guard } from "../ir/error-guards.js"
import type { ModuleIR } from "../ir/model.js"

function predicate(g: Guard, v: string): string {
  const object = `typeof ${v} === "object" && ${v} !== null`
  switch (g.kind) {
    case "literal":
      return `${v} === ${JSON.stringify(g.value)}`
    case "ref":
      return `$is$${g.name}(${v}, active)`
    case "union":
      return !g.members.length
        ? "false"
        : "(" + g.members.map((m) => predicate(m, v)).join(" || ") + ")"
    case "nonNullable":
      return `(${v} != null && ${predicate(g.inner, v)})`
    case "object": {
      const checks = [object]
      if (g.noAdt) checks.push(`!("_adt" in ${v})`)
      for (const f of g.fields) {
        const key = JSON.stringify(f.name)
        const own = `globalThis.Object.hasOwn(${v}, ${key})`
        const test = `(($field: unknown) => ${predicate(f.guard, "$field")})(globalThis.Reflect.get(${v}, ${key}))`
        checks.push(f.optional ? `(!${own} || ${test})` : `${own} && ${test}`)
      }
      return "(" + checks.join(" && ") + ")"
    }
    case "dictionary":
      return `(${object} && globalThis.Object.values(${v}).every(($item: unknown) => ${predicate(g.element, "$item")}))`
    case "array":
      return `(globalThis.Array.isArray(${v}) && globalThis.Array.from(${v}).every(($item: unknown) => ${predicate(g.element, "$item")}))`
    case "set":
      return `(${v} instanceof globalThis.Set && globalThis.Array.from(${v}).every(($item: unknown) => ${predicate(g.element, "$item")}))`
    case "map":
      return `(${v} instanceof globalThis.Map && globalThis.Array.from(${v} as globalThis.Map<unknown,unknown>).every(([$key,$value]) => ${predicate(g.key, "$key")} && ${predicate(g.value, "$value")}))`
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
          return `(${object} && typeof globalThis.Reflect.get(${v}, "then") === "function")`
        default:
          return `typeof ${v} === "${g.name}"`
      }
  }
}

export function emitErrorGuards(ir: ModuleIR) {
  return Array.from(
    errorGuards(ir.types, ir.machines),
    ([name, guard]) =>
      `function $is$${name}(v: unknown, active = new globalThis.Map<string, globalThis.Set<unknown>>()): boolean {
  const path = active.get("${name}") ?? new globalThis.Set<unknown>()
  if (path.has(v)) return true
  active.set("${name}", path)
  path.add(v)
  const result = ${predicate(guard, "v")}
  path.delete(v)
  return result
}`,
  )
}
