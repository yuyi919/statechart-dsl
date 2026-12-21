/**
 * 按 name/arity 建索引并记录推导依赖的事实库（为后续 TMS 级联撤回留口）。
 * @catalog reasoner/factBase
 */
import { freezePredicate, predicateKey, signatureKey, type Predicate } from "./term.ts"

export type FactSource =
  | { readonly kind: "base"; readonly origin?: string }
  | { readonly kind: "derived"; readonly ruleId: string; readonly supportIds: readonly string[] }

export interface FactEntry {
  readonly id: string
  readonly predicate: Predicate
  readonly source: FactSource
  /** 可选：事实创建时间或置信度，留给 ACT-R 激活度/衰减层联动。 */
  readonly meta?: {
    readonly confidence?: number
    readonly timestamp?: number
    readonly tags?: readonly string[]
  }
}

export interface FactBase {
  /** 添加一条事实并返回生成的条目。 */
  assert(predicate: Predicate, source?: FactSource, meta?: FactEntry["meta"]): FactEntry

  /** 按 ID 撤回事实（V1 只删本条，保留下游依赖记录供外部检查）。 */
  retract(factId: string): boolean

  /** 按 predicate 名称和参数个数快速检索候选事实。 */
  lookup(name: string, arity: number): readonly FactEntry[]

  /** 获取全部事实。 */
  all(): readonly FactEntry[]

  /** 判断是否存在结构等价的事实。 */
  has(predicate: Predicate): boolean

  /** 预留给 TMS：查询依赖某 factId 推导出的下游事实 ID。 */
  getDependents(factId: string): readonly string[]
}

const EMPTY_LIST: readonly [] = Object.freeze([])

function freezeSource(source?: FactSource): FactSource {
  if (source === undefined) return Object.freeze({ kind: "base" })
  if (source.kind === "base") {
    return source.origin === undefined
      ? Object.freeze({ kind: "base" })
      : Object.freeze({ kind: "base", origin: source.origin })
  }
  return Object.freeze({
    kind: "derived",
    ruleId: source.ruleId,
    supportIds: Object.freeze([...source.supportIds]),
  })
}

function freezeMeta(meta: FactEntry["meta"]): FactEntry["meta"] {
  if (meta === undefined) return undefined
  const frozen: {
    confidence?: number
    timestamp?: number
    tags?: readonly string[]
  } = {}
  if (meta.confidence !== undefined) frozen.confidence = meta.confidence
  if (meta.timestamp !== undefined) frozen.timestamp = meta.timestamp
  if (meta.tags !== undefined) frozen.tags = Object.freeze([...meta.tags])
  return Object.freeze(frozen)
}

/** 创建独立的事实库实例（无共享可变单例）。 */
export function createFactBase(): FactBase {
  let nextSeq = 1
  const entriesById = new Map<string, FactEntry>()
  const bySignature = new Map<string, FactEntry[]>()
  const signatureSnapshots = new Map<string, readonly FactEntry[]>()
  const predicateCounts = new Map<string, number>()
  const dependentsBySupport = new Map<string, Set<string>>()
  const dependentsSnapshots = new Map<string, readonly string[]>()
  let allSnapshot: readonly FactEntry[] | undefined

  function addDependent(supportId: string, derivedId: string): void {
    let set = dependentsBySupport.get(supportId)
    if (set === undefined) {
      set = new Set()
      dependentsBySupport.set(supportId, set)
    }
    set.add(derivedId)
    dependentsSnapshots.delete(supportId)
  }

  function removeDependent(supportId: string, derivedId: string): void {
    const set = dependentsBySupport.get(supportId)
    if (set === undefined) return
    set.delete(derivedId)
    if (set.size === 0) {
      dependentsBySupport.delete(supportId)
    }
    dependentsSnapshots.delete(supportId)
  }

  return {
    assert(predicate, source, meta) {
      const id = `f${nextSeq++}`
      const frozenPredicate = freezePredicate(predicate)
      const frozenSource = freezeSource(source)
      const frozenMeta = freezeMeta(meta)
      const entry: FactEntry =
        frozenMeta === undefined
          ? Object.freeze({ id, predicate: frozenPredicate, source: frozenSource })
          : Object.freeze({
              id,
              predicate: frozenPredicate,
              source: frozenSource,
              meta: frozenMeta,
            })

      entriesById.set(id, entry)
      const sig = signatureKey(frozenPredicate.name, frozenPredicate.args.length)
      let bucket = bySignature.get(sig)
      if (bucket === undefined) {
        bucket = []
        bySignature.set(sig, bucket)
      }
      bucket.push(entry)
      signatureSnapshots.delete(sig)

      const key = predicateKey(frozenPredicate)
      predicateCounts.set(key, (predicateCounts.get(key) ?? 0) + 1)

      if (frozenSource.kind === "derived") {
        for (const supportId of frozenSource.supportIds) {
          addDependent(supportId, id)
        }
      }
      allSnapshot = undefined
      return entry
    },

    retract(factId) {
      const entry = entriesById.get(factId)
      if (entry === undefined) return false

      entriesById.delete(factId)
      const sig = signatureKey(entry.predicate.name, entry.predicate.args.length)
      const bucket = bySignature.get(sig)
      if (bucket !== undefined) {
        const index = bucket.indexOf(entry)
        if (index !== -1) bucket.splice(index, 1)
        if (bucket.length === 0) bySignature.delete(sig)
        signatureSnapshots.delete(sig)
      }

      const key = predicateKey(entry.predicate)
      const nextCount = (predicateCounts.get(key) ?? 1) - 1
      if (nextCount <= 0) {
        predicateCounts.delete(key)
      } else {
        predicateCounts.set(key, nextCount)
      }

      if (entry.source.kind === "derived") {
        for (const supportId of entry.source.supportIds) {
          removeDependent(supportId, factId)
        }
      }
      allSnapshot = undefined
      return true
    },

    lookup(name, arity) {
      const sig = signatureKey(name, arity)
      const cached = signatureSnapshots.get(sig)
      if (cached !== undefined) return cached
      const bucket = bySignature.get(sig)
      if (bucket === undefined || bucket.length === 0) return EMPTY_LIST
      const snapshot = Object.freeze([...bucket])
      signatureSnapshots.set(sig, snapshot)
      return snapshot
    },

    all() {
      if (allSnapshot === undefined) {
        allSnapshot = Object.freeze([...entriesById.values()])
      }
      return allSnapshot
    },

    has(predicate) {
      return predicateCounts.has(predicateKey(predicate))
    },

    getDependents(factId) {
      const cached = dependentsSnapshots.get(factId)
      if (cached !== undefined) return cached
      const set = dependentsBySupport.get(factId)
      if (set === undefined || set.size === 0) return EMPTY_LIST
      const snapshot = Object.freeze([...set])
      dependentsSnapshots.set(factId, snapshot)
      return snapshot
    },
  }
}
