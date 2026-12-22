/**
 * V1 符号推理引擎：规则管理、后向目标查询、Proof Trace 证明树与单步前向物化。
 * @catalog reasoner/engine
 */
import { createFactBase, type FactBase, type FactEntry, type FactSource } from "./factBase.ts"
import {
  collectPredicateVarNames,
  freezePredicate,
  predicateKey,
  renamePredicate,
  signatureKey,
  v,
  type Predicate,
  type Term,
} from "./term.ts"
import {
  applySubstToPredicate,
  applySubstToTerm,
  emptySubst,
  unifyPredicates,
  type Substitution,
} from "./unify.ts"

export interface Rule {
  readonly id: string
  readonly head: Predicate
  /** 合取前提（AND）：空数组等价于无条件事实规则。 */
  readonly body: readonly Predicate[]
  /** 静态权重或运行时由 ACT-R Utility 驱动的优先级（越大越先尝试，默认 0）。 */
  readonly priority?: number
  readonly label?: string
}

export type ProofNode =
  | {
      readonly kind: "fact"
      readonly factId: string
      readonly goal: Predicate
      readonly source: FactSource
    }
  | {
      readonly kind: "rule"
      readonly ruleId: string
      readonly ruleLabel?: string
      readonly goal: Predicate
      /** 当前规则匹配产生的局部代换快照（便于 UI 高亮变量绑定）。 */
      readonly bindings: Record<string, Term>
      readonly premises: readonly ProofNode[]
    }

export interface QuerySolution {
  /** 查询变量到最终 Term 的绑定（已展开 resolve）。 */
  readonly bindings: ReadonlyMap<string, Term>
  /** 完全代换后的目标谓词。 */
  readonly resolvedGoal: Predicate
  /** 可序列化为 JSON 的证明树。 */
  readonly proof: ProofNode
  /** 消耗的推理步数。 */
  readonly steps: number
}

export interface QueryResult {
  readonly stopReason: "exhausted" | "maxSolutions" | "maxSteps" | "maxDepth"
  readonly solutions: readonly QuerySolution[]
  readonly totalSteps: number
  /** 是否因达到 maxSteps / maxDepth 预算而提前中止（防死循环保护）。 */
  readonly truncated: boolean
}

export interface QueryOptions {
  /** 默认按完全代换的目标归并，保留首次发现的证明。none 枚举原始路径。 */
  readonly dedupe?: "conclusion" | "none"
  readonly maxSolutions?: number
  readonly maxDepth?: number
  readonly maxSteps?: number
  readonly occursCheck?: boolean
}

export interface ReasonerEngine {
  readonly facts: FactBase

  addRule(rule: Rule): void
  removeRule(ruleId: string): boolean
  getRules(): readonly Rule[]

  /** 后向目标驱动查询（默认返回唯一结论和首次证明）。 */
  query(goal: Predicate, options?: QueryOptions): QueryResult

  /** 单步前向物化（可选）：把当前可推导的新事实写入 FactBase，返回新增条数。 */
  deriveOnce?(): number
}

const DEFAULT_MAX_SOLUTIONS = 100
const DEFAULT_MAX_DEPTH = 32
const DEFAULT_MAX_STEPS = 1000
const DEFAULT_OCCURS_CHECK = true

type RawProofNode =
  | {
      readonly kind: "fact"
      readonly factId: string
      readonly goal: Predicate
      readonly source: FactSource
    }
  | {
      readonly kind: "rule"
      readonly ruleId: string
      readonly ruleLabel?: string
      readonly goal: Predicate
      readonly varMapping: ReadonlyMap<string, string>
      readonly premises: readonly RawProofNode[]
    }

function freezeRule(rule: Rule): Rule {
  const frozen: {
    id: string
    head: Predicate
    body: readonly Predicate[]
    priority?: number
    label?: string
  } = {
    id: rule.id,
    head: freezePredicate(rule.head),
    body: Object.freeze(rule.body.map(freezePredicate)),
  }
  if (rule.priority !== undefined) frozen.priority = rule.priority
  if (rule.label !== undefined) frozen.label = rule.label
  return Object.freeze(frozen)
}

function finalizeProof(node: RawProofNode, subst: Substitution): ProofNode {
  if (node.kind === "fact") {
    return Object.freeze({
      kind: "fact",
      factId: node.factId,
      goal: applySubstToPredicate(node.goal, subst),
      source: node.source,
    })
  }
  const bindings: Record<string, Term> = {}
  for (const [origName, freshName] of node.varMapping) {
    const resolved = applySubstToTerm(v(freshName), subst)
    if (resolved.kind === "var" && resolved.name === freshName) continue
    Object.defineProperty(bindings, origName, {
      value: resolved,
      enumerable: true,
      writable: false,
      configurable: false,
    })
  }
  Object.freeze(bindings)
  const resolvedPremises = Object.freeze(
    node.premises.map((premise) => finalizeProof(premise, subst)),
  )
  const goal = applySubstToPredicate(node.goal, subst)
  if (node.ruleLabel === undefined) {
    return Object.freeze({
      kind: "rule",
      ruleId: node.ruleId,
      goal,
      bindings,
      premises: resolvedPremises,
    })
  }
  return Object.freeze({
    kind: "rule",
    ruleId: node.ruleId,
    ruleLabel: node.ruleLabel,
    goal,
    bindings,
    premises: resolvedPremises,
  })
}

function buildQueryBindings(
  goalVars: readonly string[],
  subst: Substitution,
): ReadonlyMap<string, Term> {
  const bindings = new Map<string, Term>()
  for (const name of goalVars) {
    const resolved = applySubstToTerm(v(name), subst)
    if (resolved.kind === "var" && resolved.name === name) continue
    bindings.set(name, resolved)
  }
  return bindings
}

function collectRuleVars(rule: Rule): Set<string> {
  const vars = new Set<string>()
  collectPredicateVarNames(rule.head, vars)
  for (const premise of rule.body) collectPredicateVarNames(premise, vars)
  return vars
}

/** 创建独立符号推理引擎实例（无共享可变单例）。 */
export function createReasonerEngine(initialRules?: readonly Rule[]): ReasonerEngine {
  const facts = createFactBase()
  const rulesById = new Map<string, Rule>()
  const ruleOrder = new Map<string, number>()
  let nextRuleOrder = 0
  let sortedRulesCache: readonly Rule[] | undefined

  function getOrderedRules(): readonly Rule[] {
    if (sortedRulesCache === undefined) {
      sortedRulesCache = Object.freeze(
        [...rulesById.values()].sort((left, right) => {
          const priorityDiff = (right.priority ?? 0) - (left.priority ?? 0)
          if (priorityDiff !== 0) return priorityDiff
          return (ruleOrder.get(left.id) ?? 0) - (ruleOrder.get(right.id) ?? 0)
        }),
      )
    }
    return sortedRulesCache
  }

  function addRule(rule: Rule): void {
    const frozen = freezeRule(rule)
    if (!ruleOrder.has(frozen.id)) {
      ruleOrder.set(frozen.id, nextRuleOrder++)
    }
    rulesById.set(frozen.id, frozen)
    sortedRulesCache = undefined
  }

  function removeRule(ruleId: string): boolean {
    const removed = rulesById.delete(ruleId)
    if (removed) {
      ruleOrder.delete(ruleId)
      sortedRulesCache = undefined
    }
    return removed
  }

  if (initialRules !== undefined) {
    for (const rule of initialRules) addRule(rule)
  }

  function query(goal: Predicate, options?: QueryOptions): QueryResult {
    const maxSolutions = options?.maxSolutions ?? DEFAULT_MAX_SOLUTIONS
    const maxDepth = options?.maxDepth ?? DEFAULT_MAX_DEPTH
    const maxSteps = options?.maxSteps ?? DEFAULT_MAX_STEPS
    const occursCheck = options?.occursCheck ?? DEFAULT_OCCURS_CHECK
    const unifyOptions = { occursCheck }

    const rootGoal = freezePredicate(goal)
    if (maxSolutions <= 0) {
      return Object.freeze({
        solutions: Object.freeze([]),
        totalSteps: 0,
        truncated: false,
        stopReason: "maxSolutions" as const,
      })
    }

    const goalVarSet = new Set<string>()
    collectPredicateVarNames(rootGoal, goalVarSet)
    const goalVars = [...goalVarSet]

    const reservedNames = new Set<string>(goalVarSet)
    const orderedRules = getOrderedRules()
    for (const rule of orderedRules) {
      for (const name of collectRuleVars(rule)) reservedNames.add(name)
    }

    let renameCounter = 1
    const nextRenameId = () => renameCounter++

    let steps = 0
    let hitDepth = false
    let hitSteps = false
    const seen = options?.dedupe === "none" ? undefined : new Set<string>()
    const solutions: QuerySolution[] = []

    const consumeStep = (): boolean => {
      if (steps >= maxSteps) {
        hitSteps = true
        return false
      }
      steps += 1
      return true
    }

    const recordSolution = (finalSubst: Substitution, rawProof: RawProofNode): void => {
      const resolvedGoal = applySubstToPredicate(rootGoal, finalSubst)
      if (seen) {
        const key = predicateKey(resolvedGoal)
        if (seen.has(key)) return
        seen.add(key)
      }
      solutions.push(
        Object.freeze({
          bindings: buildQueryBindings(goalVars, finalSubst),
          resolvedGoal,
          proof: finalizeProof(rawProof, finalSubst),
          steps,
        }),
      )
    }

    const proveGoal = (
      currentGoal: Predicate,
      subst: Substitution,
      depth: number,
      onSolved: (nextSubst: Substitution, proof: RawProofNode) => void,
    ): void => {
      if (solutions.length >= maxSolutions) return

      const candidateFacts = facts.lookup(currentGoal.name, currentGoal.args.length)
      for (const entry of candidateFacts) {
        if (solutions.length >= maxSolutions) return
        if (!consumeStep()) return
        const nextSubst = unifyPredicates(currentGoal, entry.predicate, subst, unifyOptions)
        if (nextSubst === null) continue
        onSolved(nextSubst, {
          kind: "fact",
          factId: entry.id,
          goal: entry.predicate,
          source: entry.source,
        })
      }

      for (const rule of orderedRules) {
        if (solutions.length >= maxSolutions) return
        if (
          rule.head.name !== currentGoal.name ||
          rule.head.args.length !== currentGoal.args.length
        ) {
          continue
        }
        if (!consumeStep()) return
        const mapping = new Map<string, string>()
        const renamedHead = renamePredicate(rule.head, mapping, nextRenameId, reservedNames)
        const headSubst = unifyPredicates(currentGoal, renamedHead, subst, unifyOptions)
        if (headSubst === null) continue
        if (depth >= maxDepth) {
          hitDepth = true
          continue
        }
        const renamedBody = rule.body.map((premise) =>
          renamePredicate(premise, mapping, nextRenameId, reservedNames),
        )
        proveAll(renamedBody, 0, headSubst, depth + 1, (finalSubst, premises) => {
          const rawProof: RawProofNode =
            rule.label === undefined
              ? {
                  kind: "rule",
                  ruleId: rule.id,
                  goal: currentGoal,
                  varMapping: mapping,
                  premises,
                }
              : {
                  kind: "rule",
                  ruleId: rule.id,
                  ruleLabel: rule.label,
                  goal: currentGoal,
                  varMapping: mapping,
                  premises,
                }
          onSolved(finalSubst, rawProof)
        })
      }
    }

    const proveAll = (
      goals: readonly Predicate[],
      index: number,
      subst: Substitution,
      depth: number,
      onSolved: (finalSubst: Substitution, proofs: readonly RawProofNode[]) => void,
    ): void => {
      if (solutions.length >= maxSolutions) return
      const nextGoal = goals[index]
      if (nextGoal === undefined) {
        onSolved(subst, [])
        return
      }
      proveGoal(nextGoal, subst, depth, (headSubst, headProof) => {
        if (solutions.length >= maxSolutions) return
        proveAll(goals, index + 1, headSubst, depth, (finalSubst, tailProofs) => {
          onSolved(finalSubst, [headProof, ...tailProofs])
        })
      })
    }

    proveGoal(rootGoal, emptySubst, 0, recordSolution)

    return Object.freeze({
      solutions: Object.freeze(solutions),
      totalSteps: steps,
      truncated: hitDepth || hitSteps,
      stopReason:
        solutions.length >= maxSolutions
          ? "maxSolutions"
          : hitSteps
            ? "maxSteps"
            : hitDepth
              ? "maxDepth"
              : "exhausted",
    })
  }

  function deriveOnce(): number {
    const snapshot = facts.all()
    const snapshotBySig = new Map<string, FactEntry[]>()
    for (const entry of snapshot) {
      const sig = signatureKey(entry.predicate.name, entry.predicate.args.length)
      let bucket = snapshotBySig.get(sig)
      if (bucket === undefined) {
        bucket = []
        snapshotBySig.set(sig, bucket)
      }
      bucket.push(entry)
    }

    const pending: Array<{
      readonly predicate: Predicate
      readonly source: FactSource
    }> = []
    const seenKeys = new Set<string>()

    const matchBody = (
      body: readonly Predicate[],
      index: number,
      subst: Substitution,
      supportIds: readonly string[],
      onMatch: (finalSubst: Substitution, ids: readonly string[]) => void,
    ): void => {
      const current = body[index]
      if (current === undefined) {
        onMatch(subst, supportIds)
        return
      }
      const sig = signatureKey(current.name, current.args.length)
      const candidates = snapshotBySig.get(sig)
      if (candidates === undefined) return
      for (const entry of candidates) {
        const nextSubst = unifyPredicates(current, entry.predicate, subst)
        if (nextSubst === null) continue
        matchBody(body, index + 1, nextSubst, [...supportIds, entry.id], onMatch)
      }
    }

    for (const rule of getOrderedRules()) {
      matchBody(rule.body, 0, emptySubst, [], (finalSubst, supportIds) => {
        const derived = applySubstToPredicate(rule.head, finalSubst)
        const key = predicateKey(derived)
        if (seenKeys.has(key) || facts.has(derived)) return
        seenKeys.add(key)
        pending.push({
          predicate: derived,
          source: {
            kind: "derived",
            ruleId: rule.id,
            supportIds,
          },
        })
      })
    }

    for (const item of pending) {
      facts.assert(item.predicate, item.source)
    }
    return pending.length
  }

  return {
    facts,
    addRule,
    removeRule,
    getRules: getOrderedRules,
    query,
    deriveOnce,
  }
}
