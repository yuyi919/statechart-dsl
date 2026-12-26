import { isAstNode, type AstNode } from "langium"
import {
  isDataDecl,
  isErrorDecl,
  isNamedTypeRef,
  isParam,
  isRecordField,
  type FieldDecl,
  type NamedTypeRef,
  type TypeExpr,
} from "./generated/ast.js"
import { ValueTypes, type ValueType } from "./value-types.js"
import type { SymbolLinks } from "./symbol-links.js"

// Validation deliberately leaves some TypeScript utilities to tsc. For
// navigation retain their source fields without changing assignability.
export class SymbolTypes extends ValueTypes {
  override resolve(
    type: TypeExpr | ValueType,
    awaited = false,
    seen = new Set<TypeExpr>(),
  ): ValueType {
    if (!type || Array.isArray(type) || seen.has(type)) return super.resolve(type, awaited, seen)
    const utility = (member: TypeExpr["members"][number]) =>
      !member.arrayDims.length &&
      isNamedTypeRef(member.base) &&
      ["NonNullable", "Awaited", "Exclude", "Extract"].includes(member.base.name)
    if (!type.members.some(utility)) return super.resolve(type, awaited, seen)
    const visited = new Set(seen).add(type)
    return type.members.flatMap((member) => {
      const { base } = member
      if (!utility(member) || !isNamedTypeRef(base))
        return super.resolve({ ...type, members: [member] }, awaited, visited)
      const [source, filter] = base.typeArgs
      if (!source) return []
      const atoms = this.resolve(source, awaited || base.name === "Awaited", visited)
      if (base.name === "NonNullable") return atoms.filter((t) => t !== "undefined" && t !== "null")
      if (!filter) return atoms
      const match = this.resolve(filter, false, visited)
      return atoms.filter((t) => this.accepts(match, [t]) === (base.name === "Extract"))
    })
  }

  // Strings are never edited. Renaming an explicitly selected or excluded
  // key would break Pick or silently alter the shape of Omit.
  protectKeys(ref: NamedTypeRef, links: SymbolLinks) {
    if (ref.name !== "Pick" && ref.name !== "Omit") return
    const [source, keys] = ref.typeArgs
    if (!source || !keys) return
    const receiver = this.resolve(source)
    for (const literal of this.resolve(keys)) {
      if (typeof literal !== "string" || !literal.startsWith('"')) continue
      const { targets } = this.fieldDeclarations(receiver, literal.slice(1, -1), [])
      for (const target of targets) links.blocked.add(target)
    }
  }

  fieldDeclarations(source: ValueType, key: string, context: FieldDecl[]) {
    const targets: AstNode[] = []
    let fixed = false
    for (const atom of source) {
      const start = targets.length
      if (typeof atom === "string") {
        const decl = this.declarations.get(atom)
        if (isErrorDecl(decl)) targets.push(...decl.params.filter((p) => p.name === key))
        if (isDataDecl(decl))
          for (const v of decl.variants) targets.push(...v.params.filter((p) => p.name === key))
      } else if ("fields" in atom) {
        for (const field of atom.fields) {
          if (field.name !== key) continue
          if ("source" in field && isAstNode(field.source)) targets.push(field.source)
          else if (isParam(field) && field.$containerProperty === "refinements")
            targets.push(...context.filter((f) => f.name === key))
          // Mapped record utilities may copy a field to change optionality.
          else if (!Array.isArray(field.type) && isRecordField(field.type.$container))
            targets.push(field.type.$container)
          else if (isAstNode(field)) targets.push(field)
        }
      }
      // e.g. string.length or a Record<"length", number> alternative
      if (targets.length === start && this.project([atom], [key])) fixed = true
    }
    return { targets, fixed }
  }
}
