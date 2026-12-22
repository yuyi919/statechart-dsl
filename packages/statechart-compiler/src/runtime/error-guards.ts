import { errorGuards, type Guard } from "../ir/error-guards.js"
import { declaration } from "../ir/lower.js"
import type { Machine, TopLevelDecl } from "../language/generated/ast.js"

export function liveErrorGuards(machine: Machine, decls: TopLevelDecl[]) {
  const errors = decls.filter((d) => d.$type === "ErrorDecl")
  const checks = new Map<string, (v: unknown) => boolean>()
  if (!errors.length) return checks
  const shared = decls.filter((d) => d.$container !== machine).map(declaration)
  const types = machine.typeDecls.map(declaration)
  const guards = errorGuards(shared, [{ name: machine.name, types }])
  for (const error of errors) {
    const key = error.$container === machine ? "$" + machine.name + "$" + error.name : error.name
    checks.set(error.name, (v) => check(guards.get(key)!, v, new Map()))
  }
  return checks

  function check(g: Guard, v: unknown, active: Map<string, Set<unknown>>): boolean {
    switch (g.kind) {
      case "literal":
        return v === g.value
      case "ref": {
        const path = active.get(g.name) ?? new Set<unknown>()
        if (path.has(v)) return true
        active.set(g.name, path)
        path.add(v)
        const result = check(guards.get(g.name)!, v, active)
        path.delete(v)
        return result
      }
      case "union":
        return g.members.some((m) => check(m, v, active))
      case "nonNullable":
        return v != null && check(g.inner, v, active)
      case "object":
        return (
          typeof v === "object" &&
          v !== null &&
          (!g.noAdt || !("_adt" in v)) &&
          g.fields.every((f) =>
            Object.hasOwn(v, f.name) ? check(f.guard, Reflect.get(v, f.name), active) : f.optional,
          )
        )
      case "dictionary":
        return (
          typeof v === "object" &&
          v !== null &&
          Object.values(v).every((item) => check(g.element, item, active))
        )
      case "array":
        return Array.isArray(v) && Array.from(v).every((item) => check(g.element, item, active))
      case "set":
        return v instanceof Set && Array.from(v).every((item) => check(g.element, item, active))
      case "map":
        return (
          v instanceof Map &&
          Array.from(v).every(
            ([k, item]) => check(g.key, k, active) && check(g.value, item, active),
          )
        )
      case "promise":
      case "scalar":
        switch (g.name) {
          case "never":
            return false
          case "any":
          case "unknown":
            return true
          case "void":
            return v === undefined
          case "object":
            return typeof v === "object" && v !== null
          case "Date":
            return v instanceof Date
          case "RegExp":
            return v instanceof RegExp
          case "Error":
            return v instanceof Error
          case "Promise":
            return v instanceof Promise
          case "PromiseLike":
            return (
              typeof v === "object" && v !== null && typeof Reflect.get(v, "then") === "function"
            )
          default:
            return typeof v === g.name
        }
    }
  }
}
