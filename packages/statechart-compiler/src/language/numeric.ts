import type { AstNode } from "langium"
import type { SourceSpan } from "../ir/model.js"
import {
  isGroup,
  isRuleCompareOrMatch,
  type Arithmetic,
  type Group,
  type RuleExpr,
  type ValueExpr,
} from "./generated/ast.js"

// A group in condition position is transparent, including for pattern bindings.
// A group used as an operand cannot introduce comparisons, matches or logic.
export function unwrapRule(expr: RuleExpr): RuleExpr {
  while (isRuleCompareOrMatch(expr) && !expr.compOp && !expr.isMatch && isGroup(expr.subject))
    expr = expr.subject.nested
  return expr
}

export function groupValue(group: Group): ValueExpr | undefined {
  const expr = unwrapRule(group.nested)
  if (isRuleCompareOrMatch(expr) && !expr.compOp && !expr.isMatch) return expr.subject
  return undefined
}

export function numericLocation(source: SourceSpan | AstNode, ruleId?: string): string {
  const { line, start } =
    "start" in source
      ? source
      : { line: (source.$cstNode?.range.start.line ?? 0) + 1, start: source.$cstNode?.offset ?? 0 }
  return `line ${line}, offset ${start}${ruleId ? " (" + ruleId + ")" : ""}`
}

export function normalizeNumber(n: number): number {
  return n === 0 ? 0 : n
}

export function finiteNumber(value: unknown, location: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new RangeError("Expected a finite number at " + location)
  return normalizeNumber(value)
}

export function arithmetic(
  op: Arithmetic["op"],
  left: unknown,
  right: unknown,
  location: string,
): number {
  const a = finiteNumber(left, location)
  const b = finiteNumber(right, location)
  if (op === "/" && b === 0) throw new RangeError("Division by zero at " + location)
  return finiteNumber(applyOperator(op, a, b), location)
}

export function applyOperator(op: Arithmetic["op"], a: number, b: number): number {
  switch (op) {
    case "+":
      return a + b
    case "-":
      return a - b
    case "*":
      return a * b
    case "/":
      return a / b
  }
}
