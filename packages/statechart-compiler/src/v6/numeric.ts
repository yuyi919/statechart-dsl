import type { ModuleIR, StateIR, ValueIR } from "../ir/model.js"
import { numericLocation } from "../language/numeric.js"

type Operation = Extract<ValueIR, { kind: "arithmetic" | "negated" }>

// The IR is a serializable tree. Arithmetic can occur in any nested runtime
// slot, including machines with no rules, slots or explicit events.
function hasArithmetic(ir: ModuleIR) {
  function visit(node: unknown): boolean {
    if (!node || typeof node !== "object") return false
    if (
      "kind" in node &&
      (node.kind === "arithmetic" || node.kind === "negated" || "numericGroup" in node)
    )
      return true
    return Object.values(node).some(visit)
  }
  return visit(ir.machines)
}

function hasDynamicOutput(state: StateIR): boolean {
  return (
    state.output?.kind === "path" ||
    state.output?.kind === "call" ||
    state.children.some(hasDynamicOutput)
  )
}

export function numericHelpers(ir: ModuleIR) {
  const arithmetic = hasArithmetic(ir)
  // Rules expose scalar paths, constructed payloads and pattern bindings.
  const output = ir.machines.some((m) => m.states.some(hasDynamicOutput))
  const scalar = output || ir.machines.some((m) => m.facts.length || m.rulesets.length)
  const helpers = []
  if (scalar || arithmetic)
    helpers.push(`
function $finite<T extends number>(value: T, at: string): T
function $finite(value: unknown, at: string): number
function $finite(value: unknown, at: string): number {
  if (typeof value !== "number" || !globalThis.Number.isFinite(value))
    throw new globalThis.RangeError("Expected a finite number at " + at)
  return value === 0 ? 0 : value
}
`)
  if (scalar)
    helpers.push(`
function $numericResult<T>(value: T, at: string): T
function $numericResult(value: unknown, at: string): unknown {
  return typeof value === "number" ? $finite(value, at) : value
}
`)
  if (arithmetic)
    helpers.push(`
function $divisor(value: unknown, at: string): number {
  const n = $finite(value, at)
  if (n === 0) throw new globalThis.RangeError("Division by zero at " + at)
  return n
}
`)
  return { arithmetic, output, source: helpers.join("") }
}

// Keep the left check inside the binary expression. A helper receiving both
// operands would read the right operand even if the left was invalid.
export function emitArithmetic(
  expr: Operation,
  render: (arg: ValueIR) => string,
  ruleId?: string,
): string {
  const at = JSON.stringify(numericLocation(expr.source, ruleId))
  function operand(arg: ValueIR) {
    const code = render(arg)
    return arg.kind === "arithmetic" || arg.kind === "negated" ? code : `$finite(${code}, ${at})`
  }
  if (expr.kind === "negated") return `$finite(-${operand(expr.operand)}, ${at})`
  const left = operand(expr.left)
  const right = expr.op === "/" ? `$divisor(${render(expr.right)}, ${at})` : operand(expr.right)
  return `$finite(${left} ${expr.op} ${right}, ${at})`
}
