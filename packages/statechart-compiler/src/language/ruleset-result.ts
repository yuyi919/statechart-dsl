import type { PostfixType, RulesetDecl, TypeExpr } from "./generated/ast.js"

// Give semantic consumers an ordinary Result<T, E> in the rule's scope.
// Keep the parsed arguments (and their source locations and parents) intact.
export function rulesetReturnType(rule: RulesetDecl): TypeExpr {
  if (!rule.failure) return rule.returnType
  const type: TypeExpr = { $type: "UnionType", $container: rule, members: [] }
  const member: PostfixType = {
    $type: "PostfixType",
    $container: type,
    arrayDims: [],
    base: {
      $type: "NamedTypeRef",
      get $container() {
        return member
      },
      name: "Result",
      typeArgs: [rule.returnType, rule.failure],
    },
  }
  type.members.push(member)
  return type
}
