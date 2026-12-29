import type { ValidationAcceptor } from "langium"
import type { PostfixType, RulesetDecl, TypeExpr } from "./generated/ast.js"
import { renderTypeExpr } from "./render-type.js"
import { primitive, type ValueType, type ValueTypes } from "./value-types.js"

// The same semantic type flows to coverage, IR, hover and the rule registry.
// Never write a synthetic return annotation into a parsed document.
function named(
  rule: RulesetDecl,
  name: string,
  dimensions = 0,
  typeArgs: TypeExpr[] = [],
): TypeExpr {
  const type: TypeExpr = { $type: "UnionType", $container: rule, members: [] }
  const member: PostfixType = {
    $type: "PostfixType",
    $container: type,
    arrayDims: Array.from({ length: dimensions }, () => "[" as const),
    base: {
      $type: "NamedTypeRef",
      get $container() {
        return member
      },
      name,
      typeArgs,
    },
  }
  type.members.push(member)
  return type
}

// Only complete, locally checked arms can establish an omitted result.
// A revalidated document can keep the same AST after a sibling changes.
const inferred = new WeakMap<RulesetDecl, TypeExpr>()
export function needsRuleInference(rule: RulesetDecl) {
  return (
    !rule.returnType &&
    !rule.failure &&
    !inferred.has(rule) &&
    (!rule.strategy || rule.strategy === "first" || rule.strategy === "collect")
  )
}
export function clearRuleResults(rules: RulesetDecl[]) {
  for (const rule of rules) inferred.delete(rule)
}

export function rulesetReturnType(rule: RulesetDecl): TypeExpr {
  if (rule.returnType)
    return rule.failure
      ? named(rule, "Result", 0, [rule.returnType, rule.failure])
      : rule.returnType
  if (rule.strategy === "count" || rule.strategy === "sum" || rule.strategy === "max")
    return named(rule, "number")
  return inferred.get(rule) ?? named(rule, "unknown")
}

export function ruleItemType(
  rule: RulesetDecl,
  types: ValueTypes,
  accept?: ValidationAcceptor,
): ValueType {
  const result = types.resolve(rulesetReturnType(rule))
  if (rule.strategy !== "collect") return result
  const [array] = result
  if (result.length === 1 && array && typeof array !== "string" && "element" in array)
    return array.element
  if (accept && rule.returnType && !rule.failure) {
    const type = renderTypeExpr(rule.returnType)
    const old = rule.returnType.members.length > 1 ? `(${type})` : type
    accept(
      "error",
      `Declare the whole 'collect' result as an array. For arms returning '${type}', use '-> ${old}[]'.`,
      {
        node: rule.returnType,
        code: "collect-result-array",
      },
    )
  }
  return ["unknown"]
}

type Closed = { name: string; dimensions: number }

// Widen only literals and variants. Never infer a union, guess a missing
// generic argument or silently erase an absent field in a projection.
function closedType(value: ValueType, types: ValueTypes): Closed | undefined {
  let common: Closed | undefined
  for (const atom of value) {
    let next: Closed
    if (typeof atom === "string") {
      const name = primitive(atom)
      if (
        !["string", "number", "boolean"].includes(name) &&
        (!types.declarations.has(name) || name.startsWith("#"))
      )
        return
      next = { name, dimensions: 0 }
    } else if ("element" in atom && !atom.readonly) {
      const inner = closedType(atom.element, types)
      if (!inner) return
      next = { name: inner.name, dimensions: inner.dimensions + 1 }
    } else if ("fields" in atom && atom.dataVariant) {
      next = { name: atom.dataVariant.owner, dimensions: 0 }
    } else return
    if (common && (common.name !== next.name || common.dimensions !== next.dimensions)) return
    common = next
  }
  return common
}

export function inferRuleResult(
  rule: RulesetDecl,
  arms: ValueType[],
  types: ValueTypes,
  accept: ValidationAcceptor,
) {
  const item =
    arms.length === rule.arms.length &&
    arms.every((a) => a.length) &&
    closedType(arms.flat(), types)
  if (!item) {
    accept(
      "error",
      `Cannot infer a single result type for ruleset '${rule.name}'. Declare '${rule.strategy === "collect" ? "-> T[]" : "-> T"}' explicitly for mixed, optional or unresolved arm results.`,
      {
        node: rule,
        property: "name",
        code: "ruleset-result-inference",
      },
    )
    return
  }
  inferred.set(
    rule,
    named(rule, item.name, item.dimensions + (rule.strategy === "collect" ? 1 : 0)),
  )
}
