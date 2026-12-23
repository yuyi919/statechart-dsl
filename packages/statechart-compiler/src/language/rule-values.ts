import {
  isBooleanLiteral,
  isNumberLiteral,
  isStringLiteral,
  type Literal,
} from "./generated/ast.js"

export function evaluateLiteral(lit: Literal): string | number | boolean {
  if (isStringLiteral(lit)) return lit.value
  if (isNumberLiteral(lit)) return lit.negative ? -lit.value : lit.value
  if (isBooleanLiteral(lit)) return lit.value === "true"
  return ""
}

// Keep comparisons of known inputs identical in validation and live evaluation.
export function compareRuleValues(op: string, subj: unknown, rhs: unknown): boolean {
  if (op === "==") return subj === rhs
  if (op === "!=") return subj !== rhs
  const bothStr = typeof subj === "string" && typeof rhs === "string"
  const a = bothStr ? subj : Number(subj)
  const b = bothStr ? rhs : Number(rhs)
  switch (op) {
    case ">=":
      return a >= b
    case "<=":
      return a <= b
    case ">":
      return a > b
    case "<":
      return a < b
    default:
      return false
  }
}
