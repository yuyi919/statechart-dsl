import { resolvePatternBinding } from "./module-symbols.js"
import { AstUtils } from "langium"
import {
  isCallOrPathValue,
  type FactDecl,
  type Machine,
  type RuleExpr,
  type ValueExpr,
} from "./generated/ast.js"

export function collectMachineFacts(machine: Machine): FactDecl[] {
  return machine.factsSections.flatMap((section) => section.facts)
}

// Traverse nested arguments, arithmetic and conditions with the same AST walk.
export function extractFactReferences(expr: ValueExpr | RuleExpr | undefined, out: Set<string>) {
  if (!expr) return
  for (const node of AstUtils.streamAst(expr)) {
    if (!isCallOrPathValue(node) || node.isCall || !node.path?.startsWith("facts.")) continue
    const name = node.path.split(".")[1]
    if (name && !resolvePatternBinding(node, "facts")) out.add(name)
  }
}

export interface FactSortResult {
  readonly ordered: FactDecl[]
  readonly cycles: string[][]
  readonly dependencies: Map<string, Set<string>>
}

export function sortFactsTopologically(facts: readonly FactDecl[]): FactSortResult {
  const byName = new Map<string, FactDecl>()
  const dependencies = new Map<string, Set<string>>()

  for (const fact of facts) {
    if (byName.has(fact.name)) continue
    byName.set(fact.name, fact)
    const refs = new Set<string>()
    extractFactReferences(fact.expr, refs)
    dependencies.set(fact.name, refs)
  }

  // Kahn's algorithm for deterministic topological order
  const inDegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const name of byName.keys()) {
    inDegree.set(name, 0)
    dependents.set(name, [])
  }

  for (const [name, refs] of dependencies.entries()) {
    for (const dep of refs) {
      if (!byName.has(dep)) continue
      inDegree.set(name, (inDegree.get(name) ?? 0) + 1)
      dependents.get(dep)!.push(name)
    }
  }

  const queue: string[] = []
  for (const [name, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(name)
  }

  const ordered: FactDecl[] = []
  while (queue.length > 0) {
    const curr = queue.shift()!
    const decl = byName.get(curr)
    if (decl) ordered.push(decl)
    for (const next of dependents.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1
      inDegree.set(next, nextDeg)
      if (nextDeg === 0) queue.push(next)
    }
  }

  // Detect cycles among remaining nodes via DFS
  const cycles: string[][] = []
  if (ordered.length < byName.size) {
    const orderedNames = new Set<string>(ordered.map((f) => f.name))
    const remaining = new Set<string>(
      Array.from(byName.keys()).filter((name) => !orderedNames.has(name)),
    )
    const state = new Map<string, 0 | 1 | 2>() // 0=unvisited, 1=visiting, 2=done
    const stack: string[] = []

    const dfs = (node: string) => {
      state.set(node, 1)
      stack.push(node)
      for (const dep of dependencies.get(node) ?? []) {
        if (!remaining.has(dep)) continue
        const depState = state.get(dep) ?? 0
        if (depState === 1) {
          const startIdx = stack.indexOf(dep)
          if (startIdx >= 0) {
            cycles.push([...stack.slice(startIdx), dep])
          }
        } else if (depState === 0) {
          dfs(dep)
        }
      }
      stack.pop()
      state.set(node, 2)
    }

    for (const node of remaining) {
      if ((state.get(node) ?? 0) === 0) {
        dfs(node)
      }
    }
  }

  return { ordered, cycles, dependencies }
}
