import {
  isLiteralType,
  isParenType,
  isRecordType,
  isStringLiteral,
  isNumberLiteral,
  isBooleanLiteral,
  type PostfixType,
  type PrimaryType,
  type Literal,
  isNamedTypeRef,
  type TypeExpr,
} from "./generated/ast.js"

export function renderTypeExpr(typeExpr: TypeExpr | undefined): string {
  // The outline also runs on partially parsed declarations.
  if (!typeExpr) return "unknown"
  return typeExpr.members.map(renderPostfixType).join(" | ")
}

function renderPostfixType(pt: PostfixType): string {
  const base = renderPrimaryType(pt.base)
  if (pt.arrayDims.length === 0) {
    return base
  }
  return `${base}${"[]".repeat(pt.arrayDims.length)}`
}

function renderPrimaryType(primary: PrimaryType): string {
  if (isNamedTypeRef(primary)) {
    if (primary.typeArgs.length === 0) {
      return primary.name
    }
    return `${primary.name}<${primary.typeArgs.map(renderTypeExpr).join(", ")}>`
  }
  if (isRecordType(primary)) {
    const fields = primary.fields
      .map((f) => `${f.name}${f.optional ? "?" : ""}: ${renderTypeExpr(f.type)}`)
      .join("; ")
    return `{ ${fields} }`
  }
  if (isLiteralType(primary)) {
    if (primary.isNull) return "null"
    return primary.value ? renderLiteral(primary.value) : "never"
  }
  if (isParenType(primary)) {
    return `(${renderTypeExpr(primary.inner)})`
  }
  return "unknown"
}

export function renderLiteral(lit: Literal): string {
  if (isStringLiteral(lit)) return JSON.stringify(lit.value)
  if (isNumberLiteral(lit)) return lit.negative ? `-${lit.value}` : String(lit.value)
  if (isBooleanLiteral(lit)) return lit.value
  return "undefined"
}
