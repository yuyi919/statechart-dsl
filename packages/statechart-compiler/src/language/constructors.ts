import {
  isDataDecl,
  isRuleArm,
  isErrorDecl,
  isNewtypeDecl,
  isNamedPatternArg,
  isPositionalPatternArg,
  type ConstructorPattern,
  type TopLevelDecl,
  type TypeExpr,
} from "./generated/ast.js"

// The optional ruleset header gives these two heads their meaning.
// A nested pattern always keeps its original constructor or binding name.
export function patternName(node: ConstructorPattern) {
  return isRuleArm(node.$container) && node.$container.eventPattern === node
    ? "Option." + node.name
    : node.name
}

// Only arguments may use an unqualified identifier as a binding. Keep the
// parentheses in the AST so that Name() always requires a real constructor.
export function bindingName(pattern: ConstructorPattern) {
  if (
    !pattern.called &&
    !pattern.name?.includes(".") &&
    (isPositionalPatternArg(pattern.$container) ||
      (isNamedPatternArg(pattern.$container) &&
        !["string", "number", "boolean"].includes(pattern.name)))
  )
    return pattern.name
}

export interface Constructor {
  error?: boolean
  owner: string
  name: string
  params: readonly { name: string; type: TypeExpr }[]
}

export function constructors(decl: TopLevelDecl | undefined): Constructor[] {
  if (isDataDecl(decl))
    return decl.variants.map((v) => ({
      owner: decl.name,
      name: decl.name + "." + v.name,
      params: v.params,
    }))
  if (isErrorDecl(decl))
    return [{ owner: decl.name, name: decl.name, params: decl.params, error: true }]
  if (isNewtypeDecl(decl))
    return [
      { owner: decl.name, name: decl.name, params: [{ name: "value", type: decl.wrappedType }] },
    ]
  return []
}

export function resolveConstructor(declarations: ReadonlyMap<string, TopLevelDecl>, path: string) {
  return constructors(declarations.get(path.split(".")[0]!)).find((c) => c.name === path)
}
