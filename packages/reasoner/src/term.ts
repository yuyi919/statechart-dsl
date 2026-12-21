/**
 * 符号推理内核的核心 AST（Term 与 Predicate）、构造器及不可变/键编码辅助。
 * @catalog reasoner/term
 */
export type AtomTerm = {
  readonly kind: "atom"
  readonly value: string
}

export type VarTerm = {
  readonly kind: "var"
  readonly name: string
}

export type PrimitiveTerm =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "boolean"; readonly value: boolean }

export type CompoundTerm = {
  readonly kind: "compound"
  readonly functor: string
  readonly args: readonly Term[]
}

export type Term = AtomTerm | VarTerm | PrimitiveTerm | CompoundTerm

/** 一阶谓词：事实（Fact）与目标（Goal）共享同一结构。 */
export interface Predicate {
  readonly name: string
  readonly args: readonly Term[]
}

/** 构造原子常量项。 */
export const atom = (value: string): AtomTerm => Object.freeze({ kind: "atom", value })

/** 构造逻辑变量项。 */
export const v = (name: string): VarTerm => Object.freeze({ kind: "var", name })

/** 构造数值原始项。 */
export const num = (value: number): PrimitiveTerm =>
  Object.freeze({ kind: "number", value: Object.is(value, -0) ? 0 : value })

/** 构造布尔原始项。 */
export const bool = (value: boolean): PrimitiveTerm => Object.freeze({ kind: "boolean", value })

/** 构造复合函子项并冻结参数数组。 */
export const compound = (functor: string, ...args: Term[]): CompoundTerm =>
  Object.freeze({ kind: "compound", functor, args: Object.freeze([...args]) })

/** 构造谓词并冻结参数数组。 */
export const pred = (name: string, ...args: Term[]): Predicate =>
  Object.freeze({ name, args: Object.freeze([...args]) })

/** SameValueZero 数值比较：-0 与 +0 相等，NaN 与 NaN 相等。 */
export function sameNumber(left: number, right: number): boolean {
  return left === right || (Number.isNaN(left) && Number.isNaN(right))
}

function encodeString(value: string): string {
  return `${value.length}:${value}`
}

/** 生成与结构一一对应的无歧义编码键。 */
export function encodeTerm(term: Term): string {
  switch (term.kind) {
    case "atom":
      return `a:${encodeString(term.value)}`
    case "var":
      return `v:${encodeString(term.name)}`
    case "number":
      return Number.isNaN(term.value) ? "n:NaN" : `n:${Object.is(term.value, -0) ? 0 : term.value}`
    case "boolean":
      return term.value ? "b:1" : "b:0"
    case "compound":
      return `c:${encodeString(term.functor)}(${term.args.length}:${term.args.map(encodeTerm).join(",")})`
  }
}

export function predicateKey(predicate: Predicate): string {
  return `p:${encodeString(predicate.name)}(${predicate.args.length}:${predicate.args.map(encodeTerm).join(",")})`
}

export function signatureKey(name: string, arity: number): string {
  return `${arity}:${name}`
}

/** 深拷贝并冻结 Term，避免外部修改污染索引或规则。 */
export function freezeTerm(term: Term): Term {
  switch (term.kind) {
    case "atom":
      return atom(term.value)
    case "var":
      return v(term.name)
    case "number":
      return num(term.value)
    case "boolean":
      return bool(term.value)
    case "compound":
      return Object.freeze({
        kind: "compound",
        functor: term.functor,
        args: Object.freeze(term.args.map(freezeTerm)),
      })
  }
}

/** 深拷贝并冻结 Predicate。 */
export function freezePredicate(predicate: Predicate): Predicate {
  return Object.freeze({
    name: predicate.name,
    args: Object.freeze(predicate.args.map(freezeTerm)),
  })
}

export function collectTermVarNames(term: Term, out: Set<string>): void {
  if (term.kind === "var") {
    out.add(term.name)
  } else if (term.kind === "compound") {
    for (const arg of term.args) collectTermVarNames(arg, out)
  }
}

export function collectPredicateVarNames(predicate: Predicate, out: Set<string>): void {
  for (const arg of predicate.args) collectTermVarNames(arg, out)
}

export function renameTerm(
  term: Term,
  mapping: Map<string, string>,
  nextId: () => number,
  reserved: Set<string>,
): Term {
  switch (term.kind) {
    case "atom":
    case "number":
    case "boolean":
      return term
    case "var": {
      let fresh = mapping.get(term.name)
      if (fresh === undefined) {
        fresh = `__r${nextId()}_${term.name}`
        while (reserved.has(fresh)) fresh = `__r${nextId()}_${term.name}`
        reserved.add(fresh)
        mapping.set(term.name, fresh)
      }
      return v(fresh)
    }
    case "compound":
      return Object.freeze({
        kind: "compound",
        functor: term.functor,
        args: Object.freeze(term.args.map((arg) => renameTerm(arg, mapping, nextId, reserved))),
      })
  }
}

export function renamePredicate(
  predicate: Predicate,
  mapping: Map<string, string>,
  nextId: () => number,
  reserved: Set<string>,
): Predicate {
  return Object.freeze({
    name: predicate.name,
    args: Object.freeze(predicate.args.map((arg) => renameTerm(arg, mapping, nextId, reserved))),
  })
}
