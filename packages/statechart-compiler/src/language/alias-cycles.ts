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

type Edge = {
  ref: NamedTypeRef
  unwrapPromises: boolean
  throughPromise?: true
  awaitedHere?: true
}

// Only Awaited makes Promise and PromiseLike transparent. Its operand can
// cross parentheses, unions and named aliases, but not real data fields.
function* references(type: TypeExpr | undefined, unwrapPromises = false): Generator<Edge> {
  for (const { base, arrayDims } of type?.members ?? []) {
    if (arrayDims.length) continue
    if (isParenType(base)) yield* references(base.inner, unwrapPromises)
    if (!isNamedTypeRef(base)) continue
    const { name, typeArgs } = base
    if (typeArgs.length !== (builtinTypeArity.get(name) ?? 0)) continue
    if (!builtinTypeArity.has(name)) yield { ref: base, unwrapPromises }
    else if (name === "Record") yield* references(typeArgs[0])
    else if (name === "Awaited") {
      for (const edge of references(typeArgs[0], true)) yield { ...edge, awaitedHere: true }
    } else if (name === "Promise" || name === "PromiseLike") {
      // A nested Awaited can also force the outer promise, as in Promise<Awaited<A>>.
      for (const edge of references(typeArgs[0], unwrapPromises))
        if (unwrapPromises || edge.unwrapPromises) yield { ...edge, throughPromise: true }
    } else if (typeUtilities.has(name)) {
      // Mapped fields can make 'then' optional or drop it entirely. Still
      // check their arguments for bare cycles, without assuming a thenable.
      const unwrap = unwrapPromises && !["Partial", "Pick", "Omit"].includes(name)
      for (const arg of typeArgs) yield* references(arg, unwrap)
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
  // Visiting B = Promise<A> first must not hide a later A = Awaited<B>.
  const unwrapped = new Set<TypeAliasDecl>()
  const path = new Map<TypeAliasDecl, Edge>()
  const frame = (alias: TypeAliasDecl, unwrapPromises = false) => ({
    alias,
    refs: references(alias.typeExpr, unwrapPromises),
    visited: unwrapPromises ? unwrapped : done,
  })
  for (const root of [...own, ...dependencies]) {
    if (!isTypeAliasDecl(root) || done.has(root)) continue
    const stack = [frame(root)]
    while (stack.length) {
      const { alias, refs, visited } = stack.at(-1)!
      const edge = refs.next()
      if (edge.done) {
        stack.pop()
        path.delete(alias)
        visited.add(alias)
        continue
      }
      const { ref, unwrapPromises } = edge.value
      const target = typeDeclaration(ref)
      if (!isTypeAliasDecl(target)) continue
      const owner = target.$container
      if (isMachine(owner) && owner.typeDecls.some((d) => d !== target && d.name === target.name))
        continue
      if ((unwrapPromises ? unwrapped : done).has(target)) continue
      path.set(alias, edge.value)
      if (!path.has(target)) {
        stack.push(frame(target, unwrapPromises))
        continue
      }
      const chain = [...path.keys()]
      const loop = chain.slice(chain.indexOf(target))
      // Future = Promise<Future> on its own is legal. Blame a separate
      // Awaited<Future> at the unwrapping site, not at Future's declaration.
      const promise = loop.some((d) => path.get(d)!.throughPromise)
      const consumer = promise && chain.findLast((d) => path.get(d)!.awaitedHere)
      const site =
        consumer && !loop.includes(consumer) ? consumer : (loop.find((d) => own.has(d)) ?? target)
      const route = [...loop, target].map((d) => d.name).join(" -> ")
      const hint = promise ? "Awaited unwraps Promise and PromiseLike. " : ""
      cycles.set(site, {
        ref: path.get(site)!.ref,
        message: `Cyclic type alias: ${route}. ${hint}Use a concrete type or put the recursive value in a field or container.`,
      })
    }
  }
  return cycles
}
