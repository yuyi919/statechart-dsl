/**
 * 零依赖纯 TypeScript 符号推理内核公开聚合出口（仅组织导出，不包含实现）。
 * @catalog reasoner/index
 */
export {
  atom,
  bool,
  compound,
  num,
  pred,
  v,
  type AtomTerm,
  type CompoundTerm,
  type Predicate,
  type PrimitiveTerm,
  type Term,
  type VarTerm,
} from "./term.ts"
export {
  applySubstToPredicate,
  applySubstToTerm,
  emptySubst,
  occursIn,
  resolveTerm,
  unifyPredicates,
  unifyTerms,
  type Substitution,
  type UnifyOptions,
} from "./unify.ts"
export { createFactBase, type FactBase, type FactEntry, type FactSource } from "./factBase.ts"
export {
  createReasonerEngine,
  type ProofNode,
  type QueryOptions,
  type QueryResult,
  type QuerySolution,
  type ReasonerEngine,
  type Rule,
} from "./engine.ts"
export { collectProofFactIds, collectBaseEvidenceIds } from "./evidence.ts"
