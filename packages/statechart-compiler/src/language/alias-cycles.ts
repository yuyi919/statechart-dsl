import type { AstNode } from "langium"
import {
  isMachine,
  isNamedTypeRef,
  isParenType,
  isTypeAliasDecl,
  type Model,
  type NamedTypeRef,
  type TypeAliasDecl,
  type TypeExpr,
} from "./generated/ast.js"
import { typeDeclaration } from "./module-symbols.js"
import { builtinTypeArity, typeUtilities } from "./value-types.js"

// Parentheses and union arms expose bare aliases. Stop at record fields,
// array elements and container payloads. A Record key is not a payload.
function* references(type: TypeExpr | undefined): Generator<NamedTypeRef> {
  for (const { base, arrayDims } of type?.members ?? []) {
    if (arrayDims.length) continue
    if (isParenType(base)) yield* references(base.inner)
    if (!isNamedTypeRef(base)) continue
    const { name, typeArgs } = base
    if (typeArgs.length !== (builtinTypeArity.get(name) ?? 0)) continue
    if (!builtinTypeArity.has(name)) yield base
    else if (name === "Record") yield* references(typeArgs[0])
    else if (typeUtilities.has(name)) {
      for (const arg of typeArgs) yield* references(arg)
    }
  }
}

// Keep the path keyed by declarations, not spellings. A shared alias always
// resolves its own references at its declaration site, even inside a caller
// with private types. Walk long alias chains without growing the JS stack.
export function aliasCycles(model: Model, dependencies: Iterable<AstNode>) {
  const own = new Set([...model.declarations, ...model.machines.flatMap((m) => m.typeDecls)])
  const cycles = new Map<AstNode, { ref: NamedTypeRef; message: string }>()
  const done = new Set<TypeAliasDecl>()
  const path = new Map<TypeAliasDecl, NamedTypeRef>()
  const frame = (alias: TypeAliasDecl) => ({ alias, refs: references(alias.typeExpr) })
  for (const root of [...own, ...dependencies]) {
    if (!isTypeAliasDecl(root) || done.has(root)) continue
    const stack = [frame(root)]
    while (stack.length) {
      const { alias, refs } = stack.at(-1)!
      const edge = refs.next()
      if (edge.done) {
        stack.pop()
        path.delete(alias)
        done.add(alias)
        continue
      }
      const target = typeDeclaration(edge.value)
      if (!isTypeAliasDecl(target) || done.has(target)) continue
      const owner = target.$container
      if (isMachine(owner) && owner.typeDecls.some((d) => d !== target && d.name === target.name))
        continue
      path.set(alias, edge.value)
      if (!path.has(target)) {
        stack.push(frame(target))
        continue
      }
      const chain = [...path.keys()]
      const loop = chain.slice(chain.indexOf(target))
      // Prefer a local edge. Otherwise the normal import diagnostic will
      // point at the use here and link to the offending declaration.
      const site = loop.find((d) => own.has(d)) ?? target
      const route = [...loop, target].map((d) => d.name).join(" -> ")
      cycles.set(site, {
        ref: path.get(site)!,
        message: `Cyclic type alias: ${route}. Use a concrete type or put the recursive value in a field or container.`,
      })
    }
  }
  return cycles
}
