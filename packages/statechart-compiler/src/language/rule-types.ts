import { constructors, type Constructor } from "./constructors.js"
import { referencedTypeName } from "./module-symbols.js"
import {
  isCallOrPathValue,
  isTypeAliasDecl,
  isNamedTypeRef,
  isParenType,
  type Machine,
  type TopLevelDecl,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"

export interface TypeRegistry {
  readonly constructors: ReadonlyMap<string, Constructor>
  readonly collectArrays: ReadonlySet<TypeExpr>
  readonly requiredPaths: ReadonlyMap<ValueExpr, string>
}

// Index the arm result nodes once. The same spelling in a fact, condition or
// another arm can have different requirements, so key by expression identity.
export function buildTypeRegistry(machine: Machine, decls: TopLevelDecl[]): TypeRegistry {
  const index = new Map<string, Constructor>()
  const aliases = new Map<string, TypeExpr>()
  for (const d of decls) {
    if (isTypeAliasDecl(d)) aliases.set(d.name, d.typeExpr)
    else for (const ctor of constructors(d)) index.set(ctor.name, ctor)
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
    const ctor = index.get(expr.path)
    expr.args.forEach((arg, index) => {
      const type = ctor?.params[index]?.type
      visit(arg, ruleId, type !== undefined && allowsUndefined(type))
    })
  }

  // A collect result can name the array through aliases or parentheses.
  // Stop at the first array so that an array-valued item stays required.
  function arrayType(type: TypeExpr, seen = new Set<TypeExpr>()): TypeExpr | undefined {
    if (type.members.length !== 1 || seen.has(type)) return
    seen.add(type)
    const { base, arrayDims } = type.members[0]!
    if (arrayDims.length) return type
    if (isParenType(base)) return arrayType(base.inner, seen)
    const alias = isNamedTypeRef(base) && aliases.get(base.name)
    return alias ? arrayType(alias, seen) : undefined
  }

  const collectArrays = new Set<TypeExpr>()
  for (const rule of machine.rulesets) {
    const array = rule.strategy === "collect" ? arrayType(rule.returnType) : undefined
    if (array) collectArrays.add(rule.returnType)
    const optional = allowsUndefined(array ?? rule.returnType, !!array)
    rule.arms.forEach((arm, index) => visit(arm.result, `${rule.name}#${index}`, optional))
  }
  return { constructors: index, collectArrays, requiredPaths }
}
