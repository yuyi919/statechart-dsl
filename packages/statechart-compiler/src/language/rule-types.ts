import { rulesetReturnType } from "./ruleset-result.js"
import { constructors } from "./constructors.js"
import { groupValue } from "./numeric.js"
import { variants, builtinVariant } from "./builtin-adt.js"
import { referencedTypeName } from "./module-symbols.js"
import { ValueTypes, type ValueType } from "./value-types.js"
import {
  isCallOrPathValue,
  isGroup,
  type Machine,
  type TopLevelDecl,
  type ValueExpr,
} from "./generated/ast.js"

export interface TypeRegistry {
  readonly constructors: ReadonlyMap<string, { owner: string; params: readonly { name: string }[] }>
  readonly requiredPaths: ReadonlyMap<ValueExpr, string>
}

// Index the arm result nodes once. The same spelling in a fact, condition or
// another arm can have different requirements, so key by expression identity.
export function buildTypeRegistry(machine: Machine, decls: TopLevelDecl[]): TypeRegistry {
  const types = new ValueTypes(new Map(decls.map((d) => [d.name, d])))
  const index = new Map(decls.flatMap(constructors).map((c) => [c.name, c]))
  const runtime = new Map<string, { owner: string; params: readonly { name: string }[] }>(index)
  for (const { owner, tag, payload } of variants) {
    if (!types.declarations.has(owner))
      runtime.set(owner + "." + tag, { owner, params: payload ? [{ name: payload.field }] : [] })
  }

  const requiredPaths = new Map<ValueExpr, string>()
  function visit(expr: ValueExpr, ruleId: string, expected: ValueType) {
    if (isGroup(expr)) {
      const value = groupValue(expr)
      if (value) visit(value, ruleId, expected)
      return
    }
    if (!isCallOrPathValue(expr)) return
    if (!expr.isCall) {
      if (!types.accepts(expected, ["undefined"]) && !referencedTypeName(expr))
        requiredPaths.set(expr, `Missing required value: ${ruleId} ${expr.path}`)
      return
    }
    // Even when the whole result is optional, each constructor parameter
    // has its own declaration, including those in nested calls.
    const ctor = index.get(expr.path)
    const variant = !ctor && builtinVariant(expr.path)
    expr.args.forEach((arg, i) => {
      const type = ctor?.params[i]?.type
      visit(
        arg,
        ruleId,
        type ? types.resolve(type) : variant ? types.payload(expected, variant) : [],
      )
    })
  }

  for (const rule of machine.rulesets) {
    let expected = types.resolve(rulesetReturnType(rule))
    const [item] = expected
    if (
      rule.strategy === "collect" &&
      expected.length === 1 &&
      item &&
      typeof item !== "string" &&
      "element" in item
    ) {
      expected = item.element
    }
    rule.arms.forEach((arm, index) => {
      if (arm.result) visit(arm.result, `${rule.name}#${index}`, expected)
    })
  }
  return { constructors: runtime, requiredPaths }
}
