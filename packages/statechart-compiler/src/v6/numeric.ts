import type { ModuleIR, StateIR, ValueIR } from "../ir/model.js"
import { numericLocation } from "../language/numeric.js"

type Operation = Extract<ValueIR, { kind: "arithmetic" | "negated" }>
export type NumericHelper = "$finite" | "$numericResult" | "$divisor"

export interface ScalarScope {
  at: string
  kind: "fact" | "rule" | "output" | "predicate" | "guard"
  numeric?: Set<NumericHelper>
  checkedFacts?: ReadonlySet<string>
}

// A declaration cannot guarantee the runtime type of a host read. Only an
// already checked scalar, a frozen singleton or a stable fact can skip it.
function dynamicScalar(
  expr: ValueIR,
  bindings?: ReadonlyMap<string, string>,
  checkedFacts?: ReadonlySet<string>,
) {
  if (expr.kind !== "path" || expr.numericGroup) return false
  if (expr.path === "Option.None" && !bindings?.has("Option")) return false
  return bindings?.has("facts") || !checkedFacts?.has(expr.path)
}

export function checkedScalar(
  expr: ValueIR,
  code: string,
  scope: ScalarScope,
  bindings?: ReadonlyMap<string, string>,
) {
  if (!dynamicScalar(expr, bindings, scope.checkedFacts)) return code
  scope.numeric?.add("$numericResult")
  return `$numericResult(${code}, "${scope.at}"${scope.kind === "predicate" ? " + $ruleSuffix" : ""})`
}

// Only these calls cross the private core/entry boundary. Slot defaults,
// predicates, rules and facts run in the core. emitRules collects their
// helpers separately, in a copy of this set, to avoid unused entry imports.
export function machineNumeric(ir: ModuleIR) {
  const used = new Set<NumericHelper>()
  function arithmetic(node: unknown) {
    if (!node || typeof node !== "object") return
    if (
      "kind" in node &&
      (node.kind === "arithmetic" || node.kind === "negated" || "numericGroup" in node)
    ) {
      used.add("$finite")
      if ("op" in node && node.op === "/") used.add("$divisor")
    }
    for (const child of Object.values(node)) arithmetic(child)
  }
  function output(expr: ValueIR, scalar = true) {
    if (scalar && dynamicScalar(expr)) used.add("$numericResult")
    if (expr.kind === "call" || expr.kind === "predicate") expr.args.forEach((arg) => output(arg))
    if (expr.kind === "negated") output(expr.operand, false)
    if (expr.kind === "arithmetic") {
      output(expr.left, false)
      output(expr.right, false)
    }
  }
  function visit(state: StateIR) {
    if (state.output) output(state.output)
    state.children.forEach(visit)
  }
  for (const machine of ir.machines) {
    arithmetic(machine.states)
    arithmetic(machine.initialArgs)
    arithmetic(machine.context)
    machine.states.forEach(visit)
  }
  return used
}

export function numericHelpers(used: ReadonlySet<NumericHelper>) {
  const helpers = []
  if (used.size)
    helpers.push(`
function $finite<T extends number>(value: T, at: string): T
function $finite(value: unknown, at: string): number
function $finite(value: unknown, at: string): number {
  if (typeof value !== "number" || !globalThis.Number.isFinite(value))
    throw new globalThis.RangeError("Expected a finite number at " + at)
  return value === 0 ? 0 : value
}
`)
  if (used.has("$numericResult"))
    helpers.push(`
function $numericResult<T>(value: T, at: string): T
function $numericResult(value: unknown, at: string): unknown {
  return typeof value === "number" ? $finite(value, at) : value
}
`)
  if (used.has("$divisor"))
    helpers.push(`
function $divisor(value: unknown, at: string): number {
  const n = $finite(value, at)
  if (n === 0) throw new globalThis.RangeError("Division by zero at " + at)
  return n
}
`)
  return helpers.join("")
}

// Keep the left check inside the binary expression. A helper receiving both
// operands would read the right operand even if the left was invalid.
export function emitArithmetic(
  expr: Operation,
  render: (arg: ValueIR) => string,
  ruleId?: string,
  inPredicate = false,
): string {
  const at =
    JSON.stringify(numericLocation(expr.source, ruleId)) + (inPredicate ? " + $ruleSuffix" : "")
  function operand(arg: ValueIR) {
    const code = render(arg)
    return arg.kind === "arithmetic" ||
      arg.kind === "negated" ||
      (arg.kind === "path" && arg.numericGroup)
      ? code
      : `$finite(${code}, ${at})`
  }
  if (expr.kind === "negated") return `$finite(-${operand(expr.operand)}, ${at})`
  const left = operand(expr.left)
  const right = expr.op === "/" ? `$divisor(${render(expr.right)}, ${at})` : operand(expr.right)
  return `$finite(${left} ${expr.op} ${right}, ${at})`
}
