import type { ValidationAcceptor } from "langium"
import { constructors } from "./constructors.js"
import {
  isCallOrPathValue,
  isLiteralValue,
  isNullValue,
  isPredicateDecl,
  isPureGuardCall,
  type CallOrPathValue,
  type PredicateDecl,
  type PureGuardCall,
  type TopLevelDecl,
} from "./generated/ast.js"
import type { Scope } from "./value-scope.js"
import { literalType, type ValueTypes } from "./value-types.js"

interface BuiltinPredicate {
  site: "guardLeaf"
  params: readonly ["fieldPath", "literal"]
  op: "literalEq"
  doc: string
}

// Keys are complete QualifiedNames. A built-in has no declaration, slot or
// runtime callback. Both targets consume its lowered operation.
export const builtinPredicates: ReadonlyMap<string, BuiltinPredicate> = new Map([
  [
    "toBe",
    {
      site: "guardLeaf",
      params: ["fieldPath", "literal"],
      op: "literalEq",
      doc: "Guard leaf only. Strictly compares a field with an assignable literal. No narrowing. Missing and undefined never match null.",
    },
  ],
])

export function checkBuiltinPredicateName(
  node: PredicateDecl | TopLevelDecl,
  accept: ValidationAcceptor,
) {
  for (const { name } of isPredicateDecl(node) ? [node] : constructors(node)) {
    if (builtinPredicates.has(name))
      accept("error", `'${name}' is a built-in predicate. Choose a different callable name.`, {
        node,
        property: "name",
        code: "builtin-predicate-redeclaration",
      })
  }
}

export function checkBuiltinCall(
  node: PureGuardCall | CallOrPathValue,
  spec: BuiltinPredicate,
  types: ValueTypes,
  scope: Scope,
  accept: ValidationAcceptor,
) {
  const at = { node, property: "path" } as const
  if (spec.site === "guardLeaf" && !isPureGuardCall(node))
    return accept("error", `'${node.path}' is only allowed as a direct guard leaf.`, {
      ...at,
      code: "builtin-guard-position",
    })
  if (node.args.length !== spec.params.length)
    return accept("error", `Expected ${node.path}(${spec.params.join(", ")}).`, {
      ...at,
      code: "builtin-arity",
    })

  const [field, literal] = node.args
  const [root, ...keys] =
    isCallOrPathValue(field) && !field.isCall ? (field.path?.split(".") ?? []) : []
  const source = root && scope.get(root)
  if (!source || !keys.length)
    return accept(
      "error",
      `Pass a visible field path to '${node.path}', without calls, groups or arithmetic.`,
      {
        node: field!,
        code: "builtin-field-path",
      },
    )
  const type =
    isLiteralValue(literal) && literal.value
      ? literalType(literal.value)
      : isNullValue(literal)
        ? "null"
        : undefined
  if (!type)
    return accept(
      "error",
      `Pass a string, finite number, boolean or null literal to '${node.path}'. Expressions and undefined are not allowed.`,
      {
        node: literal!,
        code: "builtin-literal",
      },
    )
  // Check the declared domain, not the broader runtime-kind equality of
  // ADR 0019. Strict projection must also succeed on every union member.
  const domain = types.project(source, keys)
  if (!domain || domain.includes("unknown") || domain.includes("any"))
    return accept(
      "error",
      `'${node.path}' requires a known field type on every alternative. Check the path and exclude any and unknown.`,
      {
        node: field!,
        code: "builtin-field-type",
      },
    )
  if (!types.accepts(domain, [type]))
    accept("error", `Literal ${type} is not assignable to field '${field!.$cstNode?.text}'.`, {
      node: literal!,
      code: "builtin-literal-type",
    })
}
