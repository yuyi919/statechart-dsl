import { errorGuards, type Guard } from "../ir/error-guards.js"
import { declaration } from "../ir/lower.js"
import type { Machine, TopLevelDecl } from "../language/generated/ast.js"

// A pattern may inspect a field through several guards before binding it.
export function patternReads(tick: () => void) {
  const cache = new WeakMap<object, Map<string, unknown>>()
  function read(obj: object, key: string): unknown {
    let fields = cache.get(obj)
    if (!fields) cache.set(obj, (fields = new Map()))
    if (!fields.has(key)) fields.set(key, Reflect.get(obj, key))
    return fields.get(key)
  }
  return { tick, read }
}

type Reads = ReturnType<typeof patternReads>

export function liveErrorGuards(machine: Machine, decls: TopLevelDecl[]) {
  const errors = decls.filter((d) => d.$type === "ErrorDecl")
  const checks = new Map<string, (v: unknown, reads: Reads) => boolean>()
  if (!errors.length) return checks
  const shared = decls.filter((d) => d.$container !== machine).map(declaration)
  const types = machine.typeDecls.map(declaration)
  const guards = errorGuards(shared, [{ name: machine.name, types }])
  for (const error of errors) {
    const key = error.$container === machine ? "$" + machine.name + "$" + error.name : error.name
    checks.set(error.name, (v, reads) => check(guards.get(key)!, v, new Map(), reads))
  }
  return checks

  function check(g: Guard, v: unknown, active: Map<string, Set<unknown>>, reads: Reads): boolean {
    reads.tick()
    switch (g.kind) {
      case "literal":
        return v === g.value
      case "ref": {
        const path = active.get(g.name) ?? new Set<unknown>()
        if (path.has(v)) return true
        active.set(g.name, path)
        path.add(v)
        const result = check(guards.get(g.name)!, v, active, reads)
        path.delete(v)
        return result
      }
      case "union":
        return g.members.some((m) => check(m, v, active, reads))
      case "nonNullable":
        return v != null && check(g.inner, v, active, reads)
      case "object":
        return (
          typeof v === "object" &&
          v !== null &&
          (!g.noAdt || !("_adt" in v)) &&
          g.fields.every((f) =>
            Object.hasOwn(v, f.name)
              ? check(f.guard, reads.read(v, f.name), active, reads)
              : f.optional,
          )
        )
      case "dictionary":
        return (
          typeof v === "object" &&
          v !== null &&
          Object.keys(v).every((key) => check(g.element, reads.read(v, key), active, reads))
        )
      case "array":
        if (!Array.isArray(v)) return false
        for (let i = 0; i < v.length; i++) {
          if (!check(g.element, reads.read(v, String(i)), active, reads)) return false
        }
        return true
      case "set":
        if (!(v instanceof Set)) return false
        for (const item of v) {
          if (!check(g.element, item, active, reads)) return false
        }
        return true
      case "map":
        if (!(v instanceof Map)) return false
        for (const [key, item] of v) {
          if (!check(g.key, key, active, reads) || !check(g.value, item, active, reads))
            return false
        }
        return true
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
              typeof v === "object" && v !== null && typeof reads.read(v, "then") === "function"
            )
          default:
            return typeof v === g.name
        }
    }
  }
}
