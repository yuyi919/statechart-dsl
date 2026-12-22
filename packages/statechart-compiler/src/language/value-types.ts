import { typeDeclaration } from "./module-symbols.js"
import {
  isDataDecl,
  isNewtypeDecl,
  isTypeAliasDecl,
  isLiteralType,
  isParenType,
  isRecordType,
  isNumberLiteral,
  isStringLiteral,
  type Literal,
  type TopLevelDecl,
  type TypeExpr,
} from "./generated/ast.js"

// null is a LiteralType in the grammar, not a NamedTypeRef.
export const builtinTypeArity = new Map<string, number>([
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

// Keep records lazy so that projecting a path through a recursive alias terminates.
// Built-in utility types outside this subset remain the generated TS checker's job.
type Field = { name: string; optional?: boolean; type: TypeExpr | ValueType }
type Atom = string | { fields: Field[] } | { element: ValueType; readonly?: boolean }
export type ValueType = Atom[]

export function literalType(value: Literal): string {
  if (isStringLiteral(value)) return JSON.stringify(value.value)
  if (isNumberLiteral(value)) return String(value.negative ? -value.value : value.value)
  return value.value
}

function primitive(name: string) {
  if (name.startsWith('"')) return "string"
  if (/^-?\d+$/.test(name)) return "number"
  if (name === "true" || name === "false") return "boolean"
  return name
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

  constructor(readonly declarations: Map<string, TopLevelDecl>) {}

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
        const decl = typeDeclaration(base)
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
        else result = [typeArgs.length ? "any" : name]
      }
      for (const _ of arrayDims) result = [{ element: result }]
      return result
    })
  }

  private field(atom: Atom, key: string): ValueType | undefined {
    if (typeof atom === "string") {
      if (atom === "any") return ["any"]
      if (primitive(atom) === "string" && key === "length") return ["number"]
      if (atom === "Error" && (key === "name" || key === "message")) return ["string"]
      const decl = this.declarations.get(atom)
      if (isNewtypeDecl(decl) && key === "value") return this.resolve(decl.wrappedType)
      if (isDataDecl(decl)) {
        const fields = decl.variants.map((v) => v.params.find((p) => p.name === key))
        if (fields.every((f) => !!f)) return fields.flatMap((f) => this.resolve(f.type))
      }
      return
    }
    if ("element" in atom) return key === "length" ? ["number"] : undefined
    const field = atom.fields.find((f) => f.name === key)
    if (!field) return
    const type = this.resolve(field.type)
    return field.optional ? [...type, "undefined"] : type
  }

  project(source: ValueType, path: string[]): ValueType | undefined {
    for (const key of path) {
      const next: ValueType = []
      let nullable = false
      for (const atom of source) {
        if (atom === "null" || atom === "undefined") {
          nullable = true
          continue
        }
        const field = this.field(atom, key)
        if (!field) return
        next.push(...field)
      }
      if (!next.length) return
      if (nullable) next.push("undefined")
      source = next
    }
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
        if (typeof to === "string") return typeof from === "string" && primitive(from) === to
        if (seen.get(to)?.has(from)) return true
        const pairs = new Map(seen).set(to, new Set(seen.get(to)).add(from))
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
