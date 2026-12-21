import {
  isCallOrPathValue,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  type FactDecl,
  type Machine,
  type RuleExpr,
  type ValueExpr,
} from "./generated/ast.js"

export function collectMachineFacts(machine: Machine): FactDecl[] {
  return machine.factsSections.flatMap((section) => section.facts)
}

export function extractFactReferencesFromValue(
  expr: ValueExpr | undefined,
  out: Set<string>,
): void {
  if (!expr) return
  if (isCallOrPathValue(expr)) {
    if (!expr.isCall && expr.path.startsWith("facts.")) {
      const rest = expr.path.slice("facts.".length)
      const factName = rest.split(".")[0]
      if (factName) {
        out.add(factName)
      }
    }
    for (const arg of expr.args) {
      extractFactReferencesFromValue(arg, out)
    }
  }
}

export function extractFactReferencesFromRuleExpr(expr: unknown, out: Set<string>): void {
  if (!expr || typeof expr !== "object") return
  if (isRuleBinaryExpr(expr as never)) {
    const bin = expr as { left?: unknown; right?: unknown }
    extractFactReferencesFromRuleExpr(bin.left, out)
    extractFactReferencesFromRuleExpr(bin.right, out)
    return
  }
  if (isRuleUnaryNot(expr as never)) {
    const un = expr as { operand?: unknown }
    extractFactReferencesFromRuleExpr(un.operand, out)
    return
  }
  if (isRuleCompareOrMatch(expr as never)) {
    const cm = expr as {
      subject?: ValueExpr
      right?: ValueExpr
      whereClause?: RuleExpr
    }
    extractFactReferencesFromValue(cm.subject, out)
    extractFactReferencesFromValue(cm.right, out)
    extractFactReferencesFromRuleExpr(cm.whereClause, out)
    return
  }
  if ("left" in expr) {
    extractFactReferencesFromRuleExpr((expr as { left?: unknown }).left, out)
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
    extractFactReferencesFromRuleExpr(fact.expr, refs)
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
