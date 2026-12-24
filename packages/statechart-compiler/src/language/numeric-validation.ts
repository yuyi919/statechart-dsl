import type { ValidationAcceptor } from "langium"
import { isNamedDelay, parseDurationToMs } from "./duration.js"
import {
  isArithmetic,
  isCallOrPathValue,
  isGroup,
  isNegated,
  type AfterTransition,
  type NumberLiteral,
  type Arithmetic,
  type Group,
  type Negated,
  type ValueExpr,
} from "./generated/ast.js"
import { resolvePatternBinding } from "./module-symbols.js"
import { groupValue, applyOperator } from "./numeric.js"
import { isNumericLiteralType, type ValueType } from "./value-types.js"

export function checkNumberLiteral(node: NumberLiteral, accept: ValidationAcceptor) {
  if (node.value !== undefined && !Number.isFinite(node.value))
    accept("error", "Numeric literals must be finite.", { node, code: "non-finite-number" })
}

export function checkDuration(node: AfterTransition, accept: ValidationAcceptor) {
  if (node.delay && !isNamedDelay(node.delay) && !Number.isFinite(parseDurationToMs(node.delay)))
    accept("error", "Duration must be finite in milliseconds.", {
      node,
      property: "delay",
      code: "non-finite-duration",
    })
}

export function isNumericExpression(node: unknown): node is Arithmetic | Negated | Group {
  return isArithmetic(node) || isNegated(node) || isGroup(node)
}

// Record only proven constants. In particular, a mutable context field's
// initializer says nothing about its value when a transition runs.
export class NumericChecks {
  private readonly constants = new Map<ValueExpr, number>()
  private readonly facts = new Map<string, number>()

  constructor(private readonly accept: ValidationAcceptor) {}

  private known(node: ValueExpr, type: ValueType | undefined) {
    const [atom] = type ?? []
    if (type?.length === 1 && typeof atom === "string" && isNumericLiteralType(atom))
      return Number(atom)
    if (
      isCallOrPathValue(node) &&
      !node.isCall &&
      this.facts.has(node.path) &&
      !resolvePatternBinding(node, "facts")
    )
      return this.facts.get(node.path)
    return this.constants.get(node)
  }

  rememberFact(name: string, value: ValueExpr, type: ValueType) {
    const n = this.known(value, type)
    if (n !== undefined) this.facts.set("facts." + name, n)
  }

  check(
    node: Arithmetic | Negated | Group,
    isStatic: boolean,
    infer: (value: ValueExpr) => ValueType | undefined,
  ): ValueType | undefined {
    if (isStatic) {
      this.accept(
        "error",
        "Arithmetic and numeric groups are unavailable in initial arguments and context defaults. Use a literal or compute the value at runtime.",
        {
          node,
          code: "static-numeric-expression",
        },
      )
      return
    }
    const operand = (value: ValueExpr) => {
      const type = infer(value)
      if (
        type &&
        (!type.length ||
          !type.every((t) => t === "number" || (typeof t === "string" && isNumericLiteralType(t))))
      ) {
        this.accept(
          "error",
          "Arithmetic operands and value groups must be numbers. No implicit conversion is performed.",
          { node: value, code: "numeric-operand" },
        )
        return
      }
      return type
    }
    if (isGroup(node)) {
      const value = groupValue(node)
      if (!value) {
        this.accept(
          "error",
          "Only a numeric expression can be grouped in a value position. Use a condition in a rule or 'where'.",
          { node, code: "numeric-operand" },
        )
        return
      }
      const type = operand(value)
      const n = this.known(value, type)
      if (n !== undefined) this.constants.set(node, n)
      return type
    }
    if (isNegated(node)) {
      const n = this.known(node.operand, operand(node.operand))
      if (n !== undefined) this.constants.set(node, -n)
      return ["number"]
    }
    const left = this.known(node.left, operand(node.left))
    const right = this.known(node.right, operand(node.right))
    if (node.op === "/" && right === 0) {
      this.accept("error", "Division by zero. Use a non-zero divisor.", {
        node: node.right,
        code: "division-by-zero",
      })
    } else if (left !== undefined && right !== undefined) {
      const result = applyOperator(node.op, left, right)
      if (Number.isFinite(result)) this.constants.set(node, result)
    }
    return ["number"]
  }
}
