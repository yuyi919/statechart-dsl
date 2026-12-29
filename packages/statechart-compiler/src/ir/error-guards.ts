import { variants } from "../language/builtin-adt.js"
import type { SignatureIR, TypeDeclIR, TypeIR } from "./model.js"

// A finite graph shared by live matching and generated .is predicates. References
// are edges rather than inlined shapes, including for recursive records and ADTs.
import type { $InputShape as Guard } from "../runtime/rule-payload.js"
export type { Guard }
type Field = Extract<Guard, { kind: "object" }>["fields"][number]

// These scalar shapes require no structural or nominal checks. Keep the
// selection shared with the emitter so both paths use the very same reader.
function scalarShapes(events: SignatureIR[], parameters: RuleInput[]) {
  const args: [string, string][] = []
  for (const { name, type } of parameters) {
    // A parameter that can alias an object must share the structural reader.
    if (
      type.kind !== "named" ||
      type.args.length ||
      !["boolean", "string", "number"].includes(type.name)
    )
      return
    args.push(["arg." + name, type.name])
  }
  const result: [string, [string, string][]][] = []
  for (const e of events) {
    const fields: [string, string][] = []
    for (const { name, type } of e.params) {
      if (
        type.kind !== "named" ||
        type.args.length ||
        !["boolean", "string", "number", "any", "unknown"].includes(type.name)
      )
        return
      fields.push([name, type.name])
    }
    result.push([e.name, fields])
  }
  return { events: Object.fromEntries(result), args: Object.fromEntries(args) }
}

type RuleInput = { name: string; type: TypeIR }

// Some({ field }) can match an open host record even when another event
// in the union declares field. Reuse the structural reader for such views.
// Flat unions with identical keys already snapshot every observable field.
export function ruleInputPlan(
  events: SignatureIR[],
  parameters: RuleInput[],
  optionalDomains: string[][],
) {
  const flat = scalarShapes(events, parameters)
  if (!optionalDomains.length) return { flat, unions: [] }
  const groups = new Map<string, string[]>()
  const keys = new Map(
    events.map((e) => [
      e.name,
      e.params
        .map((p) => p.name)
        .sort()
        .join(","),
    ]),
  )
  for (const domain of optionalDomains) {
    const names = domain.filter((tag) => keys.has(tag)).sort()
    if (names.length < 2 || (flat && names.every((tag) => keys.get(tag) === keys.get(names[0]!))))
      continue
    groups.set(names.join(","), names)
  }
  return { flat: groups.size ? undefined : flat, unions: [...groups.values()] }
}

export function inputShapes(
  shared: TypeDeclIR[],
  machine: { name: string; types: TypeDeclIR[]; events: SignatureIR[]; parameters: RuleInput[] },
) {
  return Object.fromEntries(errorGuards(shared, [machine], machine.events, machine.parameters))
}

export function errorGuards(
  shared: TypeDeclIR[],
  machines: { name: string; types: TypeDeclIR[] }[] = [],
  events?: SignatureIR[],
  parameters: RuleInput[] = [],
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
      if (!events && decl.kind === "error") pending.add(decl)
    }
  }
  register(shared, "")
  for (const machine of machines) register(machine.types, "$" + machine.name + "$")
  const guards = new Map<string, Guard>()
  const expanding = new Set<string>()
  let scope: TypeDeclIR[]
  if (events) {
    scope = machines[0]!.types
    for (const e of events)
      guards.set("event." + e.name, { kind: "object", fields: e.params.map(field) })
    for (const { name, type } of parameters) guards.set("arg." + name, compile(type))
  }
  for (const decl of pending) {
    scope = scopes.get(decl)!
    if (!guards.has(names.get(decl)!)) guards.set(names.get(decl)!, shape(decl))
  }
  return guards

  // Utility types need just the outer shape. Leave nested references lazy.
  function members(guard: Guard): Guard[] {
    if (guard.kind === "union") return guard.members.flatMap(members)
    if (guard.kind === "nonNullable") {
      return members(guard.inner).flatMap<Guard>((g) => {
        if (g.kind === "literal" && g.value === null) return []
        if (g.kind === "scalar") {
          if (g.name === "undefined" || g.name === "void") return []
          if (g.name === "unknown" || g.name === "any") return [{ kind: "nonNullable", inner: g }]
        }
        return [g]
      })
    }
    if (guard.kind !== "ref" || expanding.has(guard.name)) return [guard]
    const decl = byName.get(guard.name)!
    const previous = scope
    expanding.add(guard.name)
    scope = scopes.get(decl)!
    const resolved = guards.get(guard.name) ?? shape(decl)
    guards.set(guard.name, resolved)
    const result = members(resolved)
    expanding.delete(guard.name)
    scope = previous
    return result
  }

  function awaited(inner: Guard, resolving = new Set<Guard>()): Guard[] {
    return members(inner).flatMap((g) => {
      if (g.kind !== "promise") return [g]
      if (resolving.has(g)) return []
      resolving.add(g)
      const result = awaited(g.inner, resolving)
      resolving.delete(g)
      return result
    })
  }

  // Exclude and Extract distribute over source types. An individual value
  // (e.g. "abc" in string) cannot decide whether its entire type extends U.
  function assignable(from: Guard, to: Guard, seen = new Map<Guard, Set<Guard>>()): boolean {
    const targets = members(to)
    return members(from).every((a) =>
      targets.some((b) => {
        if (a === b || seen.get(a)?.has(b)) return true
        if (b.kind === "scalar" && (b.name === "unknown" || b.name === "any")) return true
        if (a.kind === "scalar" && (a.name === "never" || a.name === "any")) return true
        if (a.kind === "literal") {
          return b.kind === "literal"
            ? a.value === b.value
            : b.kind === "scalar" && a.value !== null && typeof a.value === b.name
        }
        if (b.kind === "scalar" && b.name === "object")
          return a.kind !== "scalar" || ["Date", "Error", "RegExp", "object"].includes(a.name)
        if (a.kind === "scalar")
          return (
            b.kind === "scalar" &&
            (a.name === b.name || (a.name === "undefined" && b.name === "void"))
          )
        const active = seen.get(a) ?? new Set<Guard>()
        seen.set(a, active)
        active.add(b)
        const result = compare(a, b)
        active.delete(b)
        return result
      }),
    )

    function compare(a: Guard, b: Guard): boolean {
      if (a.kind === "object" && b.kind === "object")
        return b.fields.every((target) => {
          const source = a.fields.find((f) => f.name === target.name)
          return source
            ? (!source.optional || !!target.optional) &&
                assignable(source.guard, target.guard, seen)
            : !!target.optional
        })
      if ("element" in a && "element" in b && a.kind === b.kind)
        return (!a.readonly || !!b.readonly) && assignable(a.element, b.element, seen)
      if (a.kind === "map" && b.kind === "map")
        return (
          (!a.readonly || !!b.readonly) &&
          assignable(a.key, b.key, seen) &&
          assignable(a.value, b.value, seen)
        )
      if (a.kind === "promise" && b.kind === "promise")
        return (a.name === b.name || b.name === "PromiseLike") && assignable(a.inner, b.inner, seen)
      return false
    }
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
        return { kind: "array", element: inner, readonly: name === "ReadonlyArray" }
      case "Set":
      case "ReadonlySet":
        return { kind: "set", element: inner, readonly: name === "ReadonlySet" }
      case "Map":
      case "ReadonlyMap":
        return {
          kind: "map",
          key: inner,
          value: compile(args[1]!),
          readonly: name === "ReadonlyMap",
        }
      case "Promise":
      case "PromiseLike":
        return { kind: "promise", name, inner }
      case "Readonly":
        return {
          kind: "union",
          members: members(inner).map((g) => (g.kind === "array" ? { ...g, readonly: true } : g)),
        }
      case "NonNullable":
        return { kind: "nonNullable", inner }
      case "Awaited":
        return { kind: "union", members: awaited(inner) }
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
      case "Extract": {
        const against = compile(args[1]!)
        // TypeScript folds literals into their primitive before distribution.
        const source = members(inner)
        const scalars = new Set(source.flatMap((g) => (g.kind === "scalar" ? [g.name] : [])))
        const parts = source.flatMap<Guard>((g) => {
          if (g.kind === "literal" && g.value !== null && scalars.has(typeof g.value)) return []
          if (g.kind === "scalar" && g.name === "boolean")
            return [
              { kind: "literal", value: true },
              { kind: "literal", value: false },
            ]
          return [g]
        })
        return {
          kind: "union",
          members: parts.filter((g) => assignable(g, against) === (name === "Extract")),
        }
      }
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
