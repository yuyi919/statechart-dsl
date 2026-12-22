import type { ProofNode } from "./engine.ts"
import type { FactBase } from "./factBase.ts"

/** IDs directly cited by a proof, including materialized shortcuts. */
export function collectProofFactIds(proof: ProofNode): ReadonlySet<string> {
  const ids = new Set<string>()
  const pending = [proof]
  while (pending.length) {
    const node = pending.pop()!
    if (node.kind === "fact") ids.add(node.factId)
    else pending.push(...node.premises)
  }
  return ids
}

/** Expand stored supports in the same fact base. Missing facts and cycle
 * back-edges are unresolved, never treated as independent evidence. */
export function collectBaseEvidenceIds(
  proof: ProofNode,
  facts: FactBase,
): {
  readonly evidenceIds: ReadonlySet<string>
  readonly unresolvedIds: ReadonlySet<string>
} {
  const evidenceIds = new Set<string>()
  const unresolvedIds = new Set<string>()
  const sources = new Map(facts.all().map((entry) => [entry.id, entry.source]))
  const active = new Set<string>()
  const visited = new Set<string>()
  const stack = Array.from(collectProofFactIds(proof), (id) => ({ id, exit: false }))
  while (stack.length) {
    const { id, exit } = stack.pop()!
    if (exit) {
      active.delete(id)
      visited.add(id)
      continue
    }
    if (visited.has(id)) continue
    const source = sources.get(id)
    if (!source || active.has(id)) {
      unresolvedIds.add(id)
    } else if (source.kind === "base") {
      evidenceIds.add(id)
    } else {
      active.add(id)
      stack.push({ id, exit: true })
      for (const support of source.supportIds) stack.push({ id: support, exit: false })
    }
  }
  return { evidenceIds, unresolvedIds }
}
