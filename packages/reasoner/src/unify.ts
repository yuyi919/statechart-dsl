/**
 * 不可变代换环境（Substitution）与一阶合一算法（Unification）。
 * @catalog reasoner/unify
 */
import { atom, bool, num, sameNumber, v, type Predicate, type Term } from "./term.ts"

export type Substitution = ReadonlyMap<string, Term>

export const emptySubst: Substitution = new Map()

export interface UnifyOptions {
  /** 是否启用 Occurs Check 防止循环引用（例如 ?x = f(?x)），默认 true。 */
  readonly occursCheck?: boolean
}

/** 解析当前代换下的最终 Term（沿变量链追踪，带环保护）。 */
export function resolveTerm(term: Term, subst: Substitution): Term {
  let current = term
  let visited: Set<string> | undefined
  while (current.kind === "var") {
    const next = subst.get(current.name)
    if (next === undefined) return current
    if (visited === undefined) {
      visited = new Set([current.name])
    } else if (visited.has(current.name)) {
      return current
    } else {
      visited.add(current.name)
    }
    current = next
  }
  return current
}

function applySubstInner(term: Term, subst: Substitution, activeVars: Set<string>): Term {
  const resolved = resolveTerm(term, subst)
  switch (resolved.kind) {
    case "atom":
      return atom(resolved.value)
    case "var":
      return v(resolved.name)
    case "number":
      return num(resolved.value)
    case "boolean":
      return bool(resolved.value)
    case "compound": {
      // 仅在 occursCheck: false 或手工传入循环代换时触发，防止无限递归。
      const boundVars = new Set<string>()
      let cursor = term
      while (cursor.kind === "var") {
        if (activeVars.has(cursor.name)) return v(cursor.name)
        boundVars.add(cursor.name)
        const next = subst.get(cursor.name)
        if (next === undefined) break
        if (boundVars.has(next.kind === "var" ? next.name : "")) break
        cursor = next
      }
      for (const name of boundVars) activeVars.add(name)
      try {
        const nextArgs = resolved.args.map((arg) => applySubstInner(arg, subst, activeVars))
        return Object.freeze({
          kind: "compound",
          functor: resolved.functor,
          args: Object.freeze(nextArgs),
        })
      } finally {
        for (const name of boundVars) activeVars.delete(name)
      }
    }
  }
}

/** 递归替换 Term 中的所有已绑定变量。 */
export function applySubstToTerm(term: Term, subst: Substitution): Term {
  return applySubstInner(term, subst, new Set())
}

/** 递归替换 Predicate 中的所有已绑定变量。 */
export function applySubstToPredicate(predicate: Predicate, subst: Substitution): Predicate {
  const activeVars = new Set<string>()
  return Object.freeze({
    name: predicate.name,
    args: Object.freeze(predicate.args.map((arg) => applySubstInner(arg, subst, activeVars))),
  })
}

function occursInInner(
  varName: string,
  term: Term,
  subst: Substitution,
  visited: Set<string>,
): boolean {
  let cursor = term
  const localVars: string[] = []
  while (cursor.kind === "var") {
    if (cursor.name === varName) return true
    if (visited.has(cursor.name)) return false
    const next = subst.get(cursor.name)
    if (next === undefined) return false
    visited.add(cursor.name)
    localVars.push(cursor.name)
    cursor = next
  }
  try {
    if (cursor.kind === "compound") {
      return cursor.args.some((arg) => occursInInner(varName, arg, subst, visited))
    }
    return false
  } finally {
    for (const name of localVars) visited.delete(name)
  }
}

/** 检查变量名是否出现在目标 Term 中。 */
export function occursIn(varName: string, term: Term, subst: Substitution): boolean {
  return occursInInner(varName, term, subst, new Set())
}

function bindVar(
  varName: string,
  term: Term,
  subst: Substitution,
  occursCheck: boolean,
): Substitution | null {
  if (term.kind === "var" && term.name === varName) return subst
  if (occursCheck && occursIn(varName, term, subst)) return null
  const next = new Map(subst)
  next.set(varName, term)
  return next
}

/**
 * 两个 Term 的合一（Unification）。
 * 成功返回扩展后的不可变 Substitution，失败返回 null。
 */
export function unifyTerms(
  left: Term,
  right: Term,
  subst: Substitution = emptySubst,
  options?: UnifyOptions,
): Substitution | null {
  const occursCheck = options?.occursCheck ?? true
  const resolvedLeft = resolveTerm(left, subst)
  const resolvedRight = resolveTerm(right, subst)

  if (resolvedLeft.kind === "var") {
    return bindVar(resolvedLeft.name, resolvedRight, subst, occursCheck)
  }
  if (resolvedRight.kind === "var") {
    return bindVar(resolvedRight.name, resolvedLeft, subst, occursCheck)
  }
  if (resolvedLeft.kind !== resolvedRight.kind) return null

  switch (resolvedLeft.kind) {
    case "atom":
      return resolvedLeft.value === (resolvedRight as typeof resolvedLeft).value ? subst : null
    case "boolean":
      return resolvedLeft.value === (resolvedRight as typeof resolvedLeft).value ? subst : null
    case "number":
      return sameNumber(resolvedLeft.value, (resolvedRight as typeof resolvedLeft).value)
        ? subst
        : null
    case "compound": {
      const rightCompound = resolvedRight as typeof resolvedLeft
      if (
        resolvedLeft.functor !== rightCompound.functor ||
        resolvedLeft.args.length !== rightCompound.args.length
      ) {
        return null
      }
      let current: Substitution | null = subst
      for (let i = 0; i < resolvedLeft.args.length; i++) {
        const leftArg = resolvedLeft.args[i]
        const rightArg = rightCompound.args[i]
        if (leftArg === undefined || rightArg === undefined || current === null) return null
        current = unifyTerms(leftArg, rightArg, current, options)
        if (current === null) return null
      }
      return current
    }
  }
}

/**
 * 两个 Predicate 的合一（要求 predicate name 与 arity 相同）。
 */
export function unifyPredicates(
  left: Predicate,
  right: Predicate,
  subst: Substitution = emptySubst,
  options?: UnifyOptions,
): Substitution | null {
  if (left.name !== right.name || left.args.length !== right.args.length) return null
  let current: Substitution | null = subst
  for (let i = 0; i < left.args.length; i++) {
    const leftArg = left.args[i]
    const rightArg = right.args[i]
    if (leftArg === undefined || rightArg === undefined || current === null) return null
    current = unifyTerms(leftArg, rightArg, current, options)
    if (current === null) return null
  }
  return current
}
