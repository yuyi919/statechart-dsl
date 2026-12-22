import { referencedTypeName } from "./module-symbols.js"
import {
  isCallOrPathValue,
  isDataDecl,
  isNamedTypeRef,
  isNewtypeDecl,
  isParenType,
  type DataDecl,
  type Machine,
  type NewtypeDecl,
  type TopLevelDecl,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"

export interface TypeRegistry {
  readonly dataDecls: ReadonlyMap<string, DataDecl>
  readonly newtypeDecls: ReadonlyMap<string, NewtypeDecl>
  readonly requiredPaths: ReadonlyMap<ValueExpr, string>
}

// Index the arm result nodes once. The same spelling in a fact, condition or
// another arm can have different requirements, so key by expression identity.
export function buildTypeRegistry(machine: Machine, decls: TopLevelDecl[]): TypeRegistry {
  const dataDecls = new Map<string, DataDecl>()
  const newtypeDecls = new Map<string, NewtypeDecl>()
  const aliases = new Map<string, TypeExpr>()
  for (const d of decls) {
    if (isDataDecl(d)) dataDecls.set(d.name, d)
    else if (isNewtypeDecl(d)) newtypeDecls.set(d.name, d)
    else aliases.set(d.name, d.typeExpr)
  }

  function allowsUndefined(type: TypeExpr, unwrapArray = false, seen = new Set<string>()): boolean {
    return type.members.some(({ base, arrayDims }) => {
      if (arrayDims.length !== (unwrapArray ? 1 : 0)) return false
      if (isParenType(base)) return allowsUndefined(base.inner, false, seen)
      if (!isNamedTypeRef(base)) return false
      if (["undefined", "unknown", "any", "void"].includes(base.name)) return true
      const alias = aliases.get(base.name)
      if (!alias || seen.has(base.name)) return false
      seen.add(base.name)
      return allowsUndefined(alias, false, seen)
    })
  }

  const requiredPaths = new Map<ValueExpr, string>()
  function visit(expr: ValueExpr, ruleId: string, optional: boolean) {
    if (!isCallOrPathValue(expr)) return
    if (!expr.isCall) {
      if (!optional && !referencedTypeName(expr))
        requiredPaths.set(expr, `Missing required value: ${ruleId} ${expr.path}`)
      return
    }
    // Even when the whole result is optional, each constructor parameter
    // has its own declaration, including those in nested calls.
    const [name, tag] = expr.path.split(".")
    const variant = dataDecls.get(name!)?.variants.find((v) => v.name === tag)
    const wrapped = newtypeDecls.get(expr.path)?.wrappedType
    expr.args.forEach((arg, index) => {
      const type = variant?.params[index]?.type ?? wrapped
      visit(arg, ruleId, type !== undefined && allowsUndefined(type))
    })
  }

  for (const rule of machine.rulesets) {
    const { members } = rule.returnType
    const unwrapArray =
      rule.strategy === "collect" && members.length === 1 && members[0]!.arrayDims.length > 0
    const optional = allowsUndefined(rule.returnType, unwrapArray)
    rule.arms.forEach((arm, index) => visit(arm.result, `${rule.name}#${index}`, optional))
  }
  return { dataDecls, newtypeDecls, requiredPaths }
}
