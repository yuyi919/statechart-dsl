import { normalizeNumber } from "./numeric.js"
import {
  isBooleanLiteral,
  isNumberLiteral,
  isStringLiteral,
  type Literal,
} from "./generated/ast.js"

// Generic rule paths may never follow prototype keys. A pattern can still
// read an explicitly declared own field and expose it as a local binding.
export const protectedRuleKeys = new Set(["__proto__", "constructor", "prototype"])

export function evaluateLiteral(lit: Literal): string | number | boolean {
  if (isStringLiteral(lit)) return lit.value
  if (isNumberLiteral(lit)) return normalizeNumber(lit.negative ? -lit.value : lit.value)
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
