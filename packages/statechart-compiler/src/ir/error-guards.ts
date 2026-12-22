import { variants } from "../language/builtin-adt.js"
import type { TypeDeclIR, TypeIR } from "./model.js"

// A finite graph shared by live matching and generated .is predicates. References
// are edges rather than inlined shapes, including for recursive records and ADTs.
interface Field {
  name: string
  optional?: boolean
  guard: Guard
}
export type Guard =
  | { kind: "ref"; name: string }
  | { kind: "scalar"; name: string }
  | { kind: "literal"; value: string | number | boolean | null }
  | { kind: "union"; members: Guard[] }
  | { kind: "object"; fields: Field[]; noAdt?: boolean }
  | { kind: "array" | "set" | "dictionary"; element: Guard }
  | { kind: "map"; key: Guard; value: Guard }
  | { kind: "nonNullable"; inner: Guard }
  | { kind: "filter"; inner: Guard; against: Guard; include: boolean }

export function errorGuards(
  shared: TypeDeclIR[],
  machines: { name: string; types: TypeDeclIR[] }[] = [],
) {
  const names = new Map<TypeDeclIR, string>()
  const byName = new Map<string, TypeDeclIR>()
  const scopes = new Map<TypeDeclIR, TypeDeclIR[]>()
  const pending = new Set<TypeDeclIR>()
  function register(types: TypeDeclIR[], prefix: string) {
    for (const decl of types) {
      names.set(decl, prefix + decl.name)
      scopes.set(decl, types)
      byName.set(prefix + decl.name, decl)
      if (decl.kind === "error") pending.add(decl)
    }
  }
  register(shared, "")
  for (const machine of machines) register(machine.types, "$" + machine.name + "$")
  const guards = new Map<string, Guard>()
  const expanding = new Set<string>()
  let scope: TypeDeclIR[]
  for (const decl of pending) {
    scope = scopes.get(decl)!
    guards.set(names.get(decl)!, shape(decl))
  }
  return guards

  // Utility types need just the outer shape. Leave nested references lazy.
  function members(guard: Guard): Guard[] {
    if (guard.kind === "union") return guard.members.flatMap(members)
    if (guard.kind !== "ref" || expanding.has(guard.name)) return [guard]
    const decl = byName.get(guard.name)!
    const previous = scope
    expanding.add(guard.name)
    scope = scopes.get(decl)!
    const result = members(guards.get(guard.name) ?? shape(decl))
    expanding.delete(guard.name)
    scope = previous
    return result
  }

  function field(p: { name: string; type: TypeIR; optional?: boolean }): Field {
    return { name: p.name, optional: !!p.optional, guard: compile(p.type) }
  }

  function tagged(tag: string, params: Field[], owner?: string): Guard {
    const fields: Field[] = [{ name: "_tag", guard: { kind: "literal", value: tag } }, ...params]
    if (owner) fields.push({ name: "_adt", guard: { kind: "literal", value: owner } })
    return { kind: "object", fields, noAdt: !owner }
  }

  function shape(decl: TypeDeclIR): Guard {
    switch (decl.kind) {
      case "error":
        return tagged(decl.name, decl.params.map(field))
      case "type":
        return compile(decl.type)
      case "newtype":
        return tagged(decl.name, [{ name: "value", guard: compile(decl.type) }])
      case "data":
        return {
          kind: "union",
          members: decl.variants.map((v) => tagged(v.name, v.params.map(field), decl.name)),
        }
    }
  }

  function compile(type: TypeIR): Guard {
    switch (type.kind) {
      case "literal":
        return type
      case "record":
        return { kind: "object", fields: type.fields.map(field) }
      case "union":
        return { kind: "union", members: type.members.map(compile) }
      case "array":
        return { kind: "array", element: compile(type.element) }
      case "named":
        break
    }
    const { name, args } = type
    const decl = scope.find((t) => t.name === name) ?? shared.find((t) => t.name === name)
    if (decl) {
      pending.add(decl)
      return { kind: "ref", name: names.get(decl)! }
    }
    if (!args.length) return { kind: "scalar", name }
    const inner = compile(args[0]!)
    switch (name) {
      case "Result":
      case "Option":
        return {
          kind: "union",
          members: variants
            .filter((v) => v.owner === name)
            .map(({ tag, payload }) =>
              tagged(
                tag,
                payload
                  ? [
                      {
                        name: payload.field,
                        guard: payload.index === 0 ? inner : compile(args[payload.index]!),
                      },
                    ]
                  : [],
                name,
              ),
            ),
        }
      case "Array":
      case "ReadonlyArray":
        return { kind: "array", element: inner }
      case "Set":
      case "ReadonlySet":
        return { kind: "set", element: inner }
      case "Map":
      case "ReadonlyMap":
        return { kind: "map", key: inner, value: compile(args[1]!) }
      case "Promise":
      case "PromiseLike":
        return { kind: "scalar", name }
      case "Readonly":
        return inner
      case "NonNullable":
        return { kind: "nonNullable", inner }
      case "Awaited":
        return args[0]?.kind === "named" &&
          ["Promise", "PromiseLike"].includes(args[0].name) &&
          args[0].args[0]
          ? compile(args[0].args[0])
          : inner
      case "Record": {
        const element = compile(args[1]!)
        const keys = members(inner)
        if (keys.every((k) => k.kind === "literal"))
          return {
            kind: "object",
            fields: keys.map((k) => ({ name: String(k.value), guard: element })),
          }
        return { kind: "dictionary", element }
      }
      case "Exclude":
      case "Extract":
        return { kind: "filter", inner, against: compile(args[1]!), include: name === "Extract" }
      case "Partial":
      case "Required":
      case "Omit":
      case "Pick": {
        const keys = args[1] && members(compile(args[1]))
        return {
          kind: "union",
          members: members(inner).map((g) => {
            if (g.kind !== "object") return g
            const fields = keys
              ? g.fields.filter(
                  (f) =>
                    keys.some((k) => k.kind === "literal" && String(k.value) === f.name) ===
                    (name === "Pick"),
                )
              : g.fields.map((f) => ({ ...f, optional: name === "Partial" }))
            return { ...g, fields }
          }),
        }
      }
      default:
        return { kind: "scalar", name: "never" }
    }
  }
}
