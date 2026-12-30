import { builtinArities, variants, type Variant } from "./builtin-adt.js"
import { typeDeclaration } from "./module-symbols.js"
import {
  isDataDecl,
  isErrorDecl,
  isNewtypeDecl,
  isTypeAliasDecl,
  isLiteralType,
  isParenType,
  isRecordType,
  isNumberLiteral,
  isStringLiteral,
  type Literal,
  type NamedTypeRef,
  type TopLevelDecl,
  type TypeExpr,
} from "./generated/ast.js"

// null is a LiteralType in the grammar, not a NamedTypeRef.
export const builtinTypeArity = new Map<string, number>([
  ...builtinArities,
  ["string", 0],
  ["number", 0],
  ["boolean", 0],
  ["undefined", 0],
  ["void", 0],
  ["unknown", 0],
  ["never", 0],
  ["any", 0],
  ["object", 0],
  ["bigint", 0],
  ["symbol", 0],
  ["Date", 0],
  ["Error", 0],
  ["RegExp", 0],
  ["Promise", 1],
  ["PromiseLike", 1],
  ["Array", 1],
  ["ReadonlyArray", 1],
  ["Set", 1],
  ["ReadonlySet", 1],
  ["Partial", 1],
  ["Required", 1],
  ["Readonly", 1],
  ["NonNullable", 1],
  ["Awaited", 1],
  ["Record", 2],
  ["Map", 2],
  ["ReadonlyMap", 2],
  ["Pick", 2],
  ["Omit", 2],
  ["Exclude", 2],
  ["Extract", 2],
])

const containers = new Set(["Promise", "PromiseLike", "Set", "ReadonlySet", "Map", "ReadonlyMap"])

// These transform an existing type without introducing a payload of their own.
export const typeUtilities = new Set([
  "Partial",
  "Required",
  "Readonly",
  "NonNullable",
  "Awaited",
  "Pick",
  "Omit",
  "Exclude",
  "Extract",
])

const widerContainers = new Map([
  ["Promise", "PromiseLike"],
  ["Set", "ReadonlySet"],
  ["Map", "ReadonlyMap"],
])

// Keep records lazy so that projecting a path through a recursive alias terminates.
// Built-in utility types outside this subset remain the generated TS checker's job.
type Field = { name: string; optional?: boolean; type: TypeExpr | ValueType }
type Instance = { variant: Variant; payload: TypeExpr | ValueType }
type Atom =
  | Instance
  | { generic: string; args: ValueType[] }
  | string
  | { fields: Field[]; dataVariant?: { owner: string; name: string } }
  | { element: ValueType; readonly?: boolean }
export type ValueType = Atom[]

export function literalType(value: Literal): string {
  if (isStringLiteral(value)) return JSON.stringify(value.value)
  if (isNumberLiteral(value)) return String(value.negative ? -value.value : value.value)
  return value.value
}

// Literal types use Number's canonical spelling, including exponent notation
// for very small or large values. Source tokens themselves have no exponent.
export function isNumericLiteralType(name: string) {
  return /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(name)
}

export function primitive(name: string) {
  if (name.startsWith('"')) return "string"
  if (isNumericLiteralType(name)) return "number"
  if (name === "true" || name === "false") return "boolean"
  return name
}

// Compare runtime kinds, not assignability. Two literal ranges may be
// disjoint but still comparable, e.g. a 0.25 | 0.5 divisor against zero.
// Keep nominal identities and stop at the outer kind of recursive values.
function comparisonKind(atom: Atom) {
  if (typeof atom === "string") return atom === "void" ? "undefined" : primitive(atom)
  if ("variant" in atom) return atom.variant.owner
  if ("fields" in atom) return atom.dataVariant?.owner ?? "Record"
  if ("element" in atom) return "Array"
  return widerContainers.get(atom.generic) ?? atom.generic
}

const scalars = new Set(["number", "string", "boolean", "bigint", "symbol", "null", "undefined"])

export function comparisonIssue(op: string, left: ValueType, right: ValueType) {
  const kinds = (type: ValueType) => new Set(type.filter((t) => t !== "never").map(comparisonKind))
  const a = kinds(left)
  const b = kinds(right)
  for (const side of [a, b]) {
    if (!side.size || side.has("unknown") || side.has("any")) return
  }
  const equality = op === "==" || op === "!="
  for (const kind of a) {
    if (b.has(kind) && (equality || kind === "number" || kind === "string")) return
  }
  if (equality) {
    const overlapsObject = (side: Set<string>) => [...side].some((k) => !scalars.has(k))
    if ((a.has("object") && overlapsObject(b)) || (b.has("object") && overlapsObject(a))) return
  }
  const describe = (side: Set<string>) =>
    [...side].map((k) => (k === "Record" ? "record" : k.replace(/^#\d+:/, ""))).join(" | ")
  return (
    `Operator '${op}' cannot compare '${describe(a)}' with '${describe(b)}'. ` +
    (equality
      ? "Select compatible fields or narrow the values with 'is'."
      : "Compare two numbers or two strings.")
  )
}

export function optionalEventType(payload: ValueType): ValueType {
  return variants
    .filter((v) => v.owner === "Option")
    .map((variant) => ({ variant, payload: variant.payload ? payload : [] }))
}

export class ValueTypes {
  // Use the ordinary name for declarations visible in this machine. Child-only
  // nominal types need separate identities, including equally named private types.
  private readonly identities = new Map<TopLevelDecl, string>()
  private nominal(decl: TopLevelDecl) {
    if (this.declarations.get(decl.name) === decl) return decl.name
    let key = this.identities.get(decl)
    if (!key) {
      key = `#${this.identities.size}:${decl.name}`
      this.identities.set(decl, key)
      this.declarations.set(key, decl)
    }
    return key
  }

  constructor(
    readonly declarations: Map<string, TopLevelDecl>,
    private readonly recoverType?: (ref: NamedTypeRef) => TopLevelDecl | undefined,
  ) {}

  private readonly mappedRecords = new Map<TypeExpr, ValueType>()
  private readonly instances = new Map<TypeExpr, Instance[]>()
  // A union may have supplied a field through an unknown alternative. Retain
  // that uncertainty through fact aliases without changing assignability.
  private readonly openProjections = new WeakSet<ValueType>()

  // A union can contain several instantiations of the same constructor.
  payload(subject: ValueType, variant: Variant): ValueType {
    return subject.flatMap((atom): ValueType =>
      typeof atom !== "string" && "variant" in atom && atom.variant === variant
        ? this.resolve(atom.payload)
        : [],
    )
  }

  resolve(type: TypeExpr | ValueType, awaited = false, seen = new Set<TypeExpr>()): ValueType {
    if (Array.isArray(type)) return type
    if (!type || seen.has(type)) return ["any"]
    const visit = (next: TypeExpr) => this.resolve(next, awaited, new Set(seen).add(type))
    return type.members.flatMap(({ base, arrayDims }): ValueType => {
      if (!base) return ["any"]
      let result: ValueType
      if (isRecordType(base)) result = [base]
      else if (isLiteralType(base)) result = [base.value ? literalType(base.value) : "null"]
      else if (isParenType(base)) result = visit(base.inner)
      else {
        const { name, typeArgs } = base
        const decl = typeDeclaration(base) ?? this.recoverType?.(base)
        // The type validator reports unresolved names and arity errors at their declarations.
        if (typeArgs.length !== (decl ? 0 : builtinTypeArity.get(name))) result = ["any"]
        else if (isTypeAliasDecl(decl)) result = visit(decl.typeExpr)
        else if (decl) result = [this.nominal(decl)]
        else if (awaited && (name === "Promise" || name === "PromiseLike") && typeArgs[0])
          result = visit(typeArgs[0])
        else if ((name === "Array" || name === "ReadonlyArray") && typeArgs[0])
          result = [
            {
              element: this.resolve(typeArgs[0], false, new Set(seen).add(type)),
              readonly: name === "ReadonlyArray",
            },
          ]
        else if (name === "Readonly" && typeArgs[0])
          result = visit(typeArgs[0]).map((atom) =>
            typeof atom !== "string" && "element" in atom ? { ...atom, readonly: true } : atom,
          )
        else if (["Record", "Partial", "Required", "Pick", "Omit"].includes(name)) {
          // Preserve identity when comparing recursive mapped records.
          const key = typeArgs[0]!
          result =
            this.mappedRecords.get(key) ?? this.mapRecord(name, typeArgs, new Set(seen).add(type))
          this.mappedRecords.set(key, result)
        } else if (builtinArities.has(name)) {
          // Intern lazy instances to terminate comparisons of recursive aliases.
          const key = typeArgs[0]!
          let instances = this.instances.get(key)
          if (!instances) {
            instances = variants
              .filter((v) => v.owner === name)
              .map((variant) => ({
                variant,
                payload: variant.payload ? typeArgs[variant.payload.index]! : [],
              }))
            this.instances.set(key, instances)
          }
          result = instances
        } else
          result = containers.has(name)
            ? [
                {
                  generic: name,
                  args: typeArgs.map((t) => this.resolve(t, false, new Set(seen).add(type))),
                },
              ]
            : [typeArgs.length ? "any" : name]
      }
      for (const _ of arrayDims) result = [{ element: result }]
      return result
    })
  }

  private mapRecord(name: string, args: TypeExpr[], seen: Set<TypeExpr>): ValueType {
    const source = this.resolve(args[0]!, false, seen)
    if (name === "Record") {
      // A finite key union describes required fields, not a covariant key parameter.
      const fields: Field[] = []
      for (const key of source) {
        if (typeof key !== "string" || !(key.startsWith('"') || isNumericLiteralType(key)))
          return [{ generic: name, args: [source, this.resolve(args[1]!, false, seen)] }]
        fields.push({ name: key.startsWith('"') ? JSON.parse(key) : key, type: args[1]! })
      }
      return [{ fields }]
    }
    const keys = args[1] && this.resolve(args[1], false, seen)
    return source.map((atom): Atom => {
      if (typeof atom === "string" || !("fields" in atom)) return "any"
      const fields = keys
        ? atom.fields.filter((field) => this.matchesKey(keys, field.name) === (name === "Pick"))
        : atom.fields.map((field) => ({ ...field, optional: name === "Partial" }))
      return { fields }
    })
  }

  private matchesKey(keys: ValueType, name: string): boolean {
    return (
      this.accepts(keys, [JSON.stringify(name)]) ||
      (isNumericLiteralType(name) && this.accepts(keys, [name]))
    )
  }

  private field(atom: Atom, key: string): ValueType | undefined {
    if (typeof atom === "string") {
      if (atom === "any") return ["any"]
      if (primitive(atom) === "string" && key === "length") return ["number"]
      const decl = this.declarations.get(atom)
      if (!decl && atom === "Error" && (key === "name" || key === "message")) return ["string"]
      if (isNewtypeDecl(decl) && key === "value") return this.resolve(decl.wrappedType)
      if (isErrorDecl(decl)) {
        if (key === "_tag") return [JSON.stringify(decl.name)]
        const field = decl.params.find((p) => p.name === key)
        return field && this.resolve(field.type)
      }
      if (isDataDecl(decl)) {
        const fields = decl.variants.map((v) => v.params.find((p) => p.name === key))
        if (fields.every((f) => !!f)) return fields.flatMap((f) => this.resolve(f.type))
      }
      return
    }
    if ("element" in atom) return key === "length" ? ["number"] : undefined
    if ("variant" in atom) {
      if (key === "_adt") return [JSON.stringify(atom.variant.owner)]
      if (key === "_tag") return [JSON.stringify(atom.variant.tag)]
      if (key === atom.variant.payload?.field) return this.resolve(atom.payload)
      return
    }
    if ("generic" in atom) {
      if (atom.generic === "Record" && this.matchesKey(atom.args[0]!, key)) return atom.args[1]
      return
    }
    const field = atom.fields.find((f) => f.name === key)
    if (!field) return
    const type = this.resolve(field.type)
    return field.optional ? [...type, "undefined"] : type
  }

  private hasKnownFields(atom: Atom, key: string) {
    if (typeof atom !== "string") return "fields" in atom
    const decl = this.declarations.get(atom)
    // A data value also carries discriminants outside the parameter list.
    return isDataDecl(decl) && decl.variants.length === 1 && key !== "_tag" && key !== "_adt"
  }

  project(
    source: ValueType,
    path: string[],
    mode: "strict" | "rule" | "match" = "strict",
    onUnknownField?: (index: number) => void,
  ): ValueType | undefined {
    let crossedVariant = false
    let open = this.openProjections.has(source)
    for (const [index, key] of path.entries()) {
      const next: ValueType = []
      let nullable = false
      let known = false
      for (const atom of source) {
        if (atom === "null" || atom === "undefined") {
          nullable = true
          continue
        }
        const variant = typeof atom !== "string" && "variant" in atom
        crossedVariant ||= variant
        const field = this.field(atom, key)
        if (!field) {
          // Rule events may omit a field on some branches. Preserve the
          // remaining branches, but never discard an unguarded ADT case.
          if (mode === "strict" || variant) return
          if (this.hasKnownFields(atom, key)) known = true
          else open = true
          nullable = true
          continue
        }
        open ||= this.openProjections.has(field)
        next.push(...field)
      }
      if (!next.length) {
        // The first segment names the fact itself and has its own diagnostics.
        if (onUnknownField && index > 0 && known && !open) {
          onUnknownField(index)
          return
        }
        return mode === "rule" && !crossedVariant ? ["any"] : undefined
      }
      if (nullable) next.push("undefined")
      source = next
    }
    if (open) this.openProjections.add(source)
    return source
  }

  accepts(target: ValueType, source: ValueType, seen = new Map<Atom, Set<Atom>>()): boolean {
    return source.every((from) =>
      target.some((to) => {
        if (from === to || from === "never" || from === "any" || to === "any" || to === "unknown")
          return true
        if (from === "boolean" && to === "true" && target.includes("false")) return true
        if (to === "void" && from === "undefined") return true
        if (to === "object")
          return (
            typeof from !== "string" ||
            this.declarations.has(from) ||
            ["Date", "Error", "RegExp"].includes(from)
          )
        if (typeof to === "string")
          return typeof from === "string"
            ? primitive(from) === to
            : "fields" in from && from.dataVariant?.owner === to
        if (seen.get(to)?.has(from)) return true
        const pairs = new Map(seen).set(to, new Set(seen.get(to)).add(from))
        if ("variant" in to)
          return (
            typeof from !== "string" &&
            "variant" in from &&
            from.variant === to.variant &&
            this.accepts(this.resolve(to.payload), this.resolve(from.payload), pairs)
          )
        if ("generic" in to) {
          if (to.generic === "Record" && typeof from !== "string" && "fields" in from)
            return from.fields.every(
              (field) =>
                !this.matchesKey(to.args[0]!, field.name) ||
                this.accepts(to.args[1]!, this.resolve(field.type), pairs),
            )
          return (
            typeof from !== "string" &&
            "generic" in from &&
            (from.generic === to.generic || widerContainers.get(from.generic) === to.generic) &&
            to.args.every((arg, i) => this.accepts(arg, from.args[i]!, pairs))
          )
        }
        if ("element" in to)
          return (
            typeof from !== "string" &&
            "element" in from &&
            (!from.readonly || !!to.readonly) &&
            this.accepts(to.element, from.element, pairs)
          )
        if (from === "null" || from === "undefined" || from === "unknown") return false
        // An all-optional target still needs a common field with a nonempty source.
        const record = typeof from !== "string" && "fields" in from ? from : undefined
        // An index signature allows a lookup but guarantees no particular key.
        if (typeof from !== "string" && "generic" in from && from.generic === "Record")
          return to.fields.every((field) => field.optional)
        let overlap = !to.fields.length || record?.fields.length === 0
        const compatible = to.fields.every((field) => {
          const actual = this.field(from, field.name)
          if (!actual) return !!field.optional
          overlap = true
          if (!field.optional && record?.fields.find((f) => f.name === field.name)?.optional)
            return false
          const expected = this.resolve(field.type)
          return this.accepts(field.optional ? [...expected, "undefined"] : expected, actual, pairs)
        })
        return compatible && overlap
      }),
    )
  }
}
