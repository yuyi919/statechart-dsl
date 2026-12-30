import { rulesetReturnType } from "./ruleset-result.js"
import type { ValidationAcceptor } from "langium"
import {
  isChoiceState,
  isConstructorPattern,
  isInvokeBranch,
  isLiteralPattern,
  isNamedPatternArg,
  isRecordPattern,
  isWildcardPattern,
  type ChoiceState,
  type InvokeBranch,
  type MatchTransitionBody,
  type Pattern,
  type RulesetDecl,
  type TypeExpr,
} from "./generated/ast.js"
import { bindingName, constructors } from "./constructors.js"
import { literalType, type ValueType, type ValueTypes } from "./value-types.js"

export function selectorResult(rule: RulesetDecl, types: ValueTypes): ValueType {
  return types.resolve(rulesetReturnType(rule))
}

type Cell = Pattern | undefined
function key(pattern: Cell) {
  if (isLiteralPattern(pattern)) return pattern.value ? literalType(pattern.value) : "null"
  if (isConstructorPattern(pattern) && !bindingName(pattern)) return pattern.name
  if (isRecordPattern(pattern)) return "{}"
}

type Variant = {
  name: string
  params: readonly { name: string; type: TypeExpr | ValueType }[]
}

function alternatives(subject: ValueType, types: ValueTypes, candidate?: Cell): Variant[] {
  return [...new Set(subject)].flatMap((atom) => {
    const simple = (name: string): Variant => ({ name, params: [] })
    if (typeof atom !== "string" && "fields" in atom) {
      // A record pattern requires own properties. When the candidate can omit
      // a field, rows requiring it cannot cover the absent case. Rows that
      // cover absence also cover presence, so no extra cases are needed.
      const required = isRecordPattern(candidate) ? candidate.fields : []
      const params = atom.fields.filter(
        (p) => !p.optional || required.some((f) => f.name === p.name),
      )
      return [{ name: "{}", params }]
    }
    if (typeof atom !== "string" && "variant" in atom) {
      const { owner, tag, payload } = atom.variant
      return [
        {
          name: owner + "." + tag,
          params: payload ? [{ name: payload.field, type: atom.payload }] : [],
        },
      ]
    }
    if (typeof atom !== "string") return [simple("_")]
    const variants = constructors(types.declarations.get(atom))
    if (variants.length) return variants
    if (atom === "boolean") return [simple("true"), simple("false")]
    return [simple(atom)]
  })
}

function fits(pattern: Cell, variant: Variant) {
  return (
    !isRecordPattern(pattern) ||
    pattern.fields.every((f) => variant.params.some((p) => p.name === f.name))
  )
}

function fields(pattern: Cell, variant: Variant): Cell[] {
  if (isRecordPattern(pattern))
    return variant.params.map((p) => pattern.fields.find((f) => f.name === p.name)?.pattern)
  const args: Cell[] = Array(variant.params.length).fill(undefined)
  if (isConstructorPattern(pattern))
    pattern.args.forEach((arg, i) => {
      const index = isNamedPatternArg(arg)
        ? variant.params.findIndex((p) => p.name === arg.fieldName)
        : i
      if (index >= 0 && index < args.length) args[index] = arg.pattern
    })
  return args
}

// Specialize a matrix of previous arms by one discriminant at a time.
// A row is kept intact across sibling fields, so (true,true) and (false,false)
// never imply coverage of (true,false). Skip unconstrained columns before
// expanding types to terminate even for recursive declarations.
function covered(
  rows: Cell[][],
  candidate: Cell[],
  subjects: ValueType[],
  types: ValueTypes,
): boolean {
  if (!rows.length) return false
  if (!candidate.length || rows.some((row) => row.every((cell) => !key(cell)))) return true
  const [head, ...rest] = candidate
  const target = key(head)
  const tail = subjects.slice(1)
  if (rows.every((row) => !key(row[0])))
    return covered(
      rows.map((row) => row.slice(1)),
      rest,
      tail,
      types,
    )
  const variants = alternatives(subjects[0]!, types, head)
  const matches = (name: string | undefined, value: string) =>
    !name ||
    name === value ||
    (["number", "string", "boolean"].includes(name) &&
      types.accepts([name], [value]) &&
      value !== "any")
  let cases = variants.filter((v) => matches(target, v.name) && fits(head, v))
  if (target && !cases.length) {
    const params = isRecordPattern(head)
      ? head.fields.map(({ name }) => ({ name, type: ["any"] }))
      : []
    cases = [{ name: target, params }]
  }
  return cases.every((variant) => {
    const specialized = rows
      .filter(([p]) => matches(key(p), variant.name) && fits(p, variant))
      .map(([p, ...tail]) => [...fields(p, variant), ...tail])
    return covered(
      specialized,
      [...fields(head, variant), ...rest],
      [...variant.params.map((p) => types.resolve(p.type)), ...tail],
      types,
    )
  })
}

// Completion uses the same specialization as exhaustiveness diagnostics.
// Callers exclude guarded rows and stop before a previous wildcard.
export function uncoveredPatterns(subject: ValueType, types: ValueTypes, rows: Cell[][]) {
  return alternatives(subject, types).filter((v) => {
    const matching = rows.filter(([p]) => {
      const name = key(p)
      return (
        (name === v.name && fits(p, v)) ||
        (!!name &&
          ["number", "string", "boolean"].includes(name) &&
          v.name !== "any" &&
          types.accepts([name], [v.name]))
      )
    })
    return !covered(
      matching.map(([p]) => fields(p, v)),
      fields(undefined, v),
      v.params.map((p) => types.resolve(p.type)),
      types,
    )
  })
}

export function checkCoverage(
  node: ChoiceState | MatchTransitionBody | InvokeBranch,
  subject: ValueType,
  types: ValueTypes,
  accept: ValidationAcceptor,
) {
  const kind = isChoiceState(node) ? "choice" : "match"
  const rows: Cell[][] = []
  let fallback = false
  for (const arm of node.arms) {
    const pattern = arm.pattern
    if (fallback)
      accept("error", `Unreachable ${kind} arm after wildcard '_'.`, {
        node: arm,
        code: `unreachable-${kind}-arm`,
      })
    else if (isWildcardPattern(pattern) && !arm.whereClause) fallback = true
    else if (covered(rows, [pattern], [subject], types)) {
      if (isWildcardPattern(pattern))
        accept("error", `Unreachable ${kind} arm after exhaustive patterns.`, {
          node: arm,
          code: `unreachable-${kind}-arm`,
        })
      else
        accept("error", `Duplicate ${kind} arm for '${key(pattern)}'.`, {
          node: pattern,
          code: `duplicate-${kind}-arm`,
        })
    }
    // A condition may fail even when the pattern matches every remaining value.
    if (!arm.whereClause) rows.push([pattern])
  }
  if (fallback) return
  const missing = uncoveredPatterns(subject, types, rows)
  if (!missing.length) return
  const label = isChoiceState(node)
    ? `choice '${node.name}'`
    : isInvokeBranch(node)
      ? "match on event.output"
      : `match on ruleset '${node.ruleset.ref?.name}'`
  const message = `Non-exhaustive ${label}: missing branch(es) ${missing.map((v) => v.name).join(", ")}.`
  if (isChoiceState(node) || isInvokeBranch(node))
    accept("error", message, { node, property: "selector", code: `non-exhaustive-${kind}` })
  else accept("error", message, { node, property: "ruleset", code: `non-exhaustive-${kind}` })
}
