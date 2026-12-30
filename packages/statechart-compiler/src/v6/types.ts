import { reservedTypes } from "../target-names.js"
import { checkedScalar, emitArithmetic, type ScalarScope } from "./numeric.js"
import { numericLocation } from "../language/numeric.js"
import { builtinArities, builtinVariant, variants, type Variant } from "../language/builtin-adt.js"
import { typeUtilities } from "../language/value-types.js"
import type { MachineIR, TypeDeclIR, ParamIR, SourceSpan, TypeIR, ValueIR } from "../ir/model.js"

export function predicateName(machine: MachineIR, name: string) {
  return `$predicate$${machine.name}$${name}`
}

export function defaultGuardName(machine: MachineIR, name: string) {
  return `$default$${machine.name}$${name}`
}

export function hostScope(machine: MachineIR) {
  return `{ context: { readonly [K in keyof $${machine.name}Context]: $${machine.name}Context[K] }, event: { type: string } }`
}

export function unsupported(node: { source: SourceSpan }, feature: string): never {
  throw new Error(
    `${node.source.uri}:${node.source.line}: XState v6 generation does not support ${feature}`,
  )
}

// Mark calls where the generator knows that dropping the result is safe.
// A blanket rewrite would also suppress enqueues, validation and host callbacks.
export function schema(type: string) {
  return `/*#__PURE__*/ $types<${type}>()`
}

export function emitType(type: TypeIR, owner: { source: SourceSpan }, machine?: MachineIR): string {
  switch (type.kind) {
    case "named":
      if (!type.name) unsupported(owner, "empty type reference")
      return (
        typeName(type.name, machine) +
        (type.args.length
          ? "<" + type.args.map((t) => emitType(t, owner, machine)).join(", ") + ">"
          : "")
      )
    case "literal":
      return JSON.stringify(type.value)
    case "array":
      return `(${emitType(type.element, owner, machine)})[]`
    case "union":
      return type.members.map((t) => emitType(t, owner, machine)).join(" | ")
    case "record":
      return fields(type.fields, machine)
  }
}

export function fields(params: (ParamIR & { optional?: boolean })[], machine?: MachineIR) {
  if (!params.length) return "{}"
  return `{ ${params.map((p) => `${p.name}${p.optional ? "?" : ""}: ${emitType(p.type, p, machine)}`).join(", ")} }`
}

export function typeName(name: string, machine?: MachineIR) {
  return machine?.types.some((t) => t.name === name) ? `$${machine.name}$${name}` : name
}

// Refer to constructors through private aliases so a data type called "event"
// cannot capture a generated variable. Local brands stay distinct across machines.
export function constructorName(name: string, machine?: MachineIR) {
  return "$new$" + typeName(name, machine)
}

// TS defers recursion through records and array / interface instances, but
// rejects the same shape through a generic type alias (TS2456). Only unfold
// a wrapper when it participates in such a cycle, never the recursive payload.
function throughAliases(type: TypeIR, name: string, aliases: ReadonlyMap<string, TypeIR>) {
  const pending = new Set([type])
  for (const item of pending) {
    if (item.kind === "union") for (const member of item.members) pending.add(member)
    if (item.kind !== "named") continue
    if (item.name === name) return true
    const next = aliases.get(item.name)
    if (next) pending.add(next)
    if (builtinArities.has(item.name) || item.name === "Record" || typeUtilities.has(item.name))
      for (const arg of item.args) pending.add(arg)
  }
  return false
}

export function typeDeclarations(types: readonly TypeDeclIR[], machine?: MachineIR) {
  const aliases = new Map<string, TypeIR>()
  for (const t of types) if (t.kind === "type") aliases.set(t.name, t.type)
  return types.map((t) => declaration(t, aliases, machine))
}

function declaration(t: TypeDeclIR, aliases: ReadonlyMap<string, TypeIR>, machine?: MachineIR) {
  const name = typeName(t.name, machine)
  if (reservedTypes.has(name)) unsupported(t, "reserved type name " + name)
  const prefix = machine ? "" : "export "
  const type = (arg: TypeIR) => emitType(arg, t, machine)
  if (t.kind === "type") {
    function rhs(item: TypeIR): string {
      if (item.kind === "union") return item.members.map(rhs).join(" | ")
      if (item.kind !== "named" || !item.args.length) return type(item)
      if (typeUtilities.has(item.name)) return `${item.name}<${item.args.map(rhs).join(", ")}>`
      if (
        (item.name === "Record" || builtinArities.has(item.name)) &&
        throughAliases(item, t.name, aliases)
      ) {
        const args = item.args.map(type)
        return item.name === "Record"
          ? `{ [$Key in ${args[0]}]: ${args[1]} }`
          : builtinShape(item.name, args)
      }
      return type(item)
    }
    return `${prefix}type ${name} = ${rhs(t.type)}`
  }
  const brand = `$brand$${name}`
  const base = `readonly [${brand}]: true`
  function payload(params: ParamIR[]) {
    return params.map((p, i) => `, [${JSON.stringify(p.name)}]: $arg${i}`).join("")
  }
  let shape: string, factory: string
  if (t.kind === "error") {
    shape = `{ ${base}; readonly _tag: "${t.name}"${t.params.map((p) => `; readonly ${p.name}: ${type(p.type)}`).join("")} }`
    const args = t.params.map((p, i) => `$arg${i}: ${type(p.type)}`)
    factory = `/*#__PURE__*/ globalThis.Object.assign((${args.join(", ")}): ${name} => ({ _tag: "${t.name}"${payload(t.params)} } as ${name}), {
   is: (v: unknown): v is ${name} => $is$${name}(v)
 })`
  } else if (t.kind !== "data") {
    const wrapped = type(t.type)
    shape = `{ ${base}; readonly _tag: "${t.name}"; readonly value: ${wrapped} }`
    factory = `/*#__PURE__*/ globalThis.Object.assign((value: ${wrapped}): ${name} => ({ _tag: "${t.name}", value } as ${name}), {
   is: (v: unknown): v is ${name} => typeof v === "object" && v !== null && !("_adt" in v) && "_tag" in v && v._tag === "${t.name}"
 })`
  } else {
    shape = t.variants
      .map(
        (v) =>
          `{ ${base}; readonly _adt: "${t.name}"; readonly _tag: "${v.name}"${v.params.map((p) => `; readonly ${p.name}: ${type(p.type)}`).join("")} }`,
      )
      .join(" | ")
    const variants = t.variants.map((v) => {
      const tag = `"${v.name}"`
      const variant = `globalThis.Extract<${name}, { _tag: ${tag} }>`
      const args = v.params.map((p, i) => `$arg${i}: ${type(p.type)}`)
      const fn = args.length ? `(${args.join(", ")}) => ` : "/*#__PURE__*/ globalThis.Object.freeze"
      return `[${tag}]: ${fn}({ _adt: "${t.name}", _tag: ${tag}${payload(v.params)} } as ${variant}),
 is${v.name}: (v: unknown): v is ${variant} => typeof v === "object" && v !== null && "_adt" in v && v._adt === "${t.name}" && "_tag" in v && v._tag === ${tag}`
    })
    factory = `{\n${variants.join(",\n")}\n} as const`
    // Protect both the shared value and its slot, just like Option.None.
    if (t.variants.some((v) => !v.params.length))
      factory = `/*#__PURE__*/ globalThis.Object.freeze(${factory})`
  }
  return `declare const ${brand}: unique symbol
${prefix}type ${name} = ${shape}
${prefix}const ${name} = ${factory}
const ${constructorName(t.name, machine)} = ${name}`
}

function variantShape({ owner, tag, payload }: Variant, args: readonly string[]) {
  const base = `readonly _adt: "${owner}"; readonly _tag: "${tag}"`
  return `{ ${base}${payload ? `; readonly ${payload.field}: ${args[payload.index] ?? "unknown"}` : ""} }`
}

function builtinShape(name: string, args: readonly string[]) {
  return variants
    .filter((v) => v.owner === name)
    .map((v) => variantShape(v, args))
    .join(" | ")
}

export function builtinDeclaration(name: string) {
  const typeParams = ["T", "E"].slice(0, builtinArities.get(name))
  const members: string[] = []
  for (const variant of variants.filter((v) => v.owner === name)) {
    const { tag, payload } = variant
    const param = payload && typeParams[payload.index]
    const fn = payload
      ? `<const ${param},>(${payload.field}: ${param}) => `
      : "/*#__PURE__*/ globalThis.Object.freeze"
    members.push(
      `${tag}: ${fn}({ _adt: "${name}", _tag: "${tag}"${payload ? ", " + payload.field : ""} } as const)`,
    )
    const guard = variantShape(variant, [])
    members.push(
      `is${tag}: (v: unknown): v is ${guard} => typeof v === "object" && v !== null && "_adt" in v && v._adt === "${name}" && "_tag" in v && v._tag === "${tag}"${payload ? ` && globalThis.Object.hasOwn(v, "${payload.field}")` : ""}`,
    )
  }
  return `export type ${name}<${typeParams.join(", ")}> = ${builtinShape(name, typeParams)}
export const ${name} = /*#__PURE__*/ globalThis.Object.freeze({ ${members.join(",\n")} } as const)
const ${constructorName(name)} = ${name}`
}

// Expand only the outer type. Constructor arguments and array elements
// are resolved separately so recursive aliases can be used as payloads.
export function resolveOuterType(
  type: TypeIR,
  types: readonly TypeDeclIR[],
  seen = new Set<string>(),
): TypeIR {
  if (type.kind === "union")
    return { kind: "union", members: type.members.map((t) => resolveOuterType(t, types, seen)) }
  if (type.kind !== "named") return type
  const decl = types.find((t) => t.name === type.name)
  if (!decl && type.name === "Readonly" && type.args[0])
    return resolveOuterType(type.args[0], types, seen)
  if (decl?.kind === "type" && !seen.has(type.name))
    return resolveOuterType(decl.type, types, new Set(seen).add(type.name))
  return type
}

function payloadType(type: TypeIR, variant: Variant): TypeIR {
  if (type.kind === "union")
    return { kind: "union", members: type.members.map((t) => payloadType(t, variant)) }
  if (type.kind === "named" && type.name === variant.owner && variant.payload)
    return type.args[variant.payload.index]!
  if (type.kind === "named" && ["any", "unknown", "object"].includes(type.name))
    return { kind: "named", name: "unknown", args: [] }
  return { kind: "named", name: "never", args: [] }
}

export function allowsUndefined(type: TypeIR, types: readonly TypeDeclIR[]): boolean {
  function accepts(t: TypeIR): boolean {
    if (t.kind === "union") return t.members.some(accepts)
    return t.kind === "named" && ["undefined", "unknown", "any", "void"].includes(t.name)
  }
  return accepts(resolveOuterType(type, types))
}

export type Bindings = ReadonlyMap<string, string>

// Explicit selector reads, including paths beneath the selection, share its
// snapshot. A local binding named event or ctx still wins inside its scope.
export function pathSegments(path: string, bindings?: Bindings) {
  const keys = path.split(".")
  if (!bindings?.size || bindings.has(keys[0]!)) return keys
  for (const key of bindings.keys()) {
    if (path === key) return [key]
    if (path.startsWith(key + ".")) return [key, ...path.slice(key.length + 1).split(".")]
  }
  return keys
}

function fieldAccess(
  path: string,
  bindings?: Bindings,
  dependencies?: Set<string>,
  strictInput = false,
) {
  const [root, ...keys] = pathSegments(path, bindings)
  if (!root) return
  let base = bindings?.get(root)
  if (base === "input" && strictInput) return
  if (!base && (root === "context" || root === "ctx")) base = "context"
  if (!base && root === "event") base = "event"
  if (!base && root === "facts") {
    if (dependencies) {
      const key = keys.shift()!
      dependencies.add(key)
      base = "$ref$" + key
    } else {
      if (keys.length === 1) return "facts." + keys[0]
      base = "facts"
    }
  }
  if (base) return keys.reduce((ref, key) => `$field(${ref}, "${key}")`, base)
}

export type RuleScope = ScalarScope & { ruleId?: string; withIdentity?: boolean } & (
    | { kind: "fact"; dependencies: Set<string> }
    | { kind: "rule" | "output" }
    | { kind: "predicate" | "guard"; helpers: { checkBoolean: boolean }; readsContext?: boolean }
  )

interface ValueOptions {
  resolvePath?: (path: string) => string | undefined
  renderArgument?: (arg: ValueIR, index: number) => string
  scope?: RuleScope | undefined
  operand?: boolean
}

export function value(
  expr: ValueIR,
  owner: { source: SourceSpan },
  machine?: MachineIR,
  bindings?: Bindings,
  options: ValueOptions = {},
): string {
  if (expr.kind === "literal") return JSON.stringify(expr.value)
  if (expr.kind === "path" && expr.numericGroup) {
    options.scope?.numeric?.add("$finite")
    const raw = value({ kind: "path", path: expr.path }, owner, machine, bindings, {
      ...options,
      operand: true,
    })
    const at =
      JSON.stringify(numericLocation(expr.numericGroup, options.scope?.ruleId)) +
      (options.scope?.kind === "predicate" ? " + $ruleSuffix" : "")
    return `$finite(${raw}, ${at})`
  }
  if (expr.kind === "arithmetic" || expr.kind === "negated") {
    options.scope?.numeric?.add("$finite")
    if (expr.kind === "arithmetic" && expr.op === "/") options.scope?.numeric?.add("$divisor")
    const operand = { ...options, operand: true }
    return emitArithmetic(
      expr,
      (arg) => value(arg, owner, machine, bindings, operand),
      options.scope?.ruleId,
      options.scope?.kind === "predicate",
    )
  }
  const [root, ...path] = pathSegments(expr.path, expr.kind === "path" ? bindings : undefined)
  if (!root) return unsupported(owner, "empty expression")
  if (expr.kind === "call" || expr.kind === "predicate") {
    const suffix = path.length ? "." + path.join(".") : ""
    const args = expr.args.map((arg, i) => {
      const rendered =
        options.renderArgument?.(arg, i) ?? value(arg, owner, machine, bindings, options)
      return options.scope ? checkedScalar(arg, rendered, options.scope, bindings) : rendered
    })
    if (expr.kind === "predicate") {
      if (!machine) return unsupported(owner, "predicate without machine")
      if (options.scope?.kind === "predicate") args.push("$ruleSuffix")
      else if (options.scope?.ruleId) args.push(JSON.stringify(" (" + options.scope.ruleId + ")"))
      if (options.scope?.withIdentity) {
        if (options.scope.kind === "fact") args.push('""')
        args.push("$original")
      }
      return `${predicateName(machine, expr.path)}(${args.join(", ")})`
    }
    return `/*#__PURE__*/ ${constructorName(root, machine)}${suffix}(${args.join(", ")})`
  }
  if (options.scope?.kind === "guard" && root === "ctx" && !bindings?.has(root))
    options.scope.readsContext = true
  const resolved =
    options.resolvePath?.(expr.path) ?? (options.operand && fieldAccess(expr.path, bindings))
  if (resolved) return resolved
  // Transition arguments retain TypeScript property checks. A matched binding
  // can itself be absent, while the event, context and facts roots always exist.
  const local = bindings?.get(root)
  if (local) return [local, ...path].join("?.")
  // A concrete event can exclude an entire fact. TypeScript treats
  // undefined?.field as a property access on never, but the DSL returns
  // undefined for each missing step, including a known-absent intermediate.
  if (expr.absentOnTrigger || ((root === "facts" || root === "event") && path.length > 1)) {
    const access = fieldAccess(expr.path, bindings)
    if (access) return access
  }
  const suffix = path.length ? "." + path.join("?.") : ""
  if (root === "ctx" || root === "context") return "context" + suffix
  if (root === "event" || root === "facts") return root + suffix
  if (path.length === 1) return constructorName(root, machine) + suffix
  return unsupported(owner, "expression " + expr.path)
}

// Constructor payloads have their own contracts, even in facts and conditions.
// A bare read and an inferred Option.Some/Result.Ok payload can stay undefined.
export function typedValue(
  expr: ValueIR,
  machine: MachineIR,
  visibleTypes: readonly TypeDeclIR[],
  expected: TypeIR | undefined,
  label: string,
  bindings?: Bindings,
  scope?: RuleScope,
  // A child input belongs to the callee. Nested constructor arguments belong to the caller.
  expectedTypes = visibleTypes,
): string {
  const options: ValueOptions = {
    scope,
    resolvePath(path) {
      // An absent operand fails at its operation. Only a direct read has
      // the result's required type and uses the missing-field diagnostic.
      const required = expr.kind === "path" && expected
      const access = fieldAccess(
        path,
        bindings,
        scope?.kind === "fact" ? scope.dependencies : undefined,
        !!required,
      )
      return access && required && !allowsUndefined(required, expectedTypes)
        ? `$required(${access}, "${label} ${path}")`
        : access
    },
  }
  if (expr.kind !== "call" && expr.kind !== "predicate")
    return value(expr, machine, machine, bindings, options)
  const [type, variant] = expr.path.split(".")
  const decl = visibleTypes.find((t) => t.name === type)
  const predicate =
    expr.kind === "predicate" && machine.predicates.find((p) => p.name === expr.path)
  const builtin = !predicate && !decl && builtinVariant(expr.path)
  const params =
    decl?.kind === "error"
      ? decl.params
      : decl?.kind === "data"
        ? decl.variants.find((v) => v.name === variant)?.params
        : undefined
  options.renderArgument = (arg, i) =>
    typedValue(
      arg,
      machine,
      visibleTypes,
      predicate
        ? predicate.params[i]?.type
        : builtin && expected
          ? payloadType(resolveOuterType(expected, expectedTypes), builtin)
          : decl?.kind === "newtype"
            ? decl.type
            : params?.[i]?.type,
      label,
      bindings,
      scope,
      builtin ? expectedTypes : visibleTypes,
    )
  return value(expr, machine, machine, bindings, options)
}

export function eventType(event: MachineIR["events"][number], machine: MachineIR) {
  const tag = `{ type: "${event.name}" }`
  return event.params.length ? `${tag} & ${fields(event.params, machine)}` : tag
}

export function eventUnion(events: MachineIR["events"], machine: MachineIR) {
  return events.map((event) => eventType(event, machine)).join(" | ")
}

export function enqueueType(machine: MachineIR) {
  return machine.internalEvents || machine.emitted ? `$${machine.name}Enqueue` : "$Enqueue"
}
