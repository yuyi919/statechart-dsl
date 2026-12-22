import {
  isBooleanLiteral,
  isChoiceState,
  isCompoundState,
  isConstructorPattern,
  isDirectTransitionBody,
  isEventTransition,
  isFinalState,
  isLiteralPattern,
  isMatchTransitionBody,
  isNumberLiteral,
  isParallelState,
  isRecordPattern,
  isStringLiteral,
  isWildcardPattern,
  type ChoiceArm,
  type MatchArm,
  type DirectTransitionBody,
  type InvokeBranch,
  type CompletionTransition,
  type AfterTransition,
  type ValueExpr,
  type Literal,
  type Machine,
  type Pattern,
  type StateNode,
} from "./generated/ast.js"
import { collectQualifiedStates } from "./statechart-scope.js"

type Edge =
  | DirectTransitionBody
  | MatchArm
  | ChoiceArm
  | AfterTransition
  | InvokeBranch
  | CompletionTransition

export function compileMachineToMermaid(machine: Machine): string {
  const lines: string[] = ["stateDiagram-v2"]

  // Mermaid uses one namespace, even across parallel regions.
  const states = collectQualifiedStates(machine)
  const counts = new Map<string, number>()
  for (const [, { name }] of states) counts.set(name, (counts.get(name) ?? 0) + 1)
  const ids = new Map(
    states.map(([path, state]) => [state, counts.get(state.name) === 1 ? state.name : path]),
  )
  const id = (state?: StateNode) => (state ? (ids.get(state) ?? state.name) : "?")

  if (machine.initial?.ref) {
    lines.push(`    [*] --> ${id(machine.initial.ref)}${inputLabel(machine.initialArgs, " : ")}`)
  }

  const emitState = (state: StateNode, indent: string) => {
    const from = id(state)
    const emitEdge = (edge: Edge, label: string) => {
      const guard = "guard" in edge && edge.guard ? ` [${edge.guard.guard.$refText}]` : ""
      lines.push(`${indent}${from} --> ${id(edge.target.ref)} : ${label}${guard}${edgeLabel(edge)}`)
    }
    if (isFinalState(state)) {
      const output = state.output ? ` : output ${valueLabel(state.output)}` : ""
      lines.push(`${indent}${from} --> [*]${output}`)
      return
    }
    if (isChoiceState(state)) {
      lines.push(`${indent}state ${from} <<choice>>`)
      for (const arm of state.arms) {
        const label = `choice ${from} [${state.selector} => ${patternLabel(arm.pattern)}]`
        emitEdge(arm, label)
      }
      return
    }
    if (isCompoundState(state)) {
      // Mermaid replaces the displayed name and permits only one composite state description.
      const details = []
      if (state.params.length) details.push(`input ${state.params.map((p) => p.name).join(", ")}`)
      if (state.refinements.length)
        details.push(`where ${state.refinements.map((p) => p.name).join(", ")}`)
      if (details.length) lines.push(`${indent}${from} : ${from} (${details.join(" / ")})`)
      if (state.children.length > 0) {
        lines.push(`${indent}state ${from} {`)
        const initial =
          state.initial?.ref ?? (state.children.length === 1 ? state.children[0] : undefined)
        if (initial) {
          lines.push(`${indent}    [*] --> ${id(initial)}${inputLabel(state.initialArgs, " : ")}`)
        }
        for (const child of state.children) {
          emitState(child, `${indent}    `)
        }
        lines.push(`${indent}}`)
      }
      for (const tr of state.transitions) {
        if (isEventTransition(tr)) {
          const evName = tr.event.ref?.name ?? "?"
          if (isDirectTransitionBody(tr.body)) {
            emitEdge(tr.body, evName)
          } else if (isMatchTransitionBody(tr.body)) {
            const rsName = tr.body.ruleset.ref?.name ?? "?"
            for (const arm of tr.body.arms) {
              emitEdge(arm, `${evName} [${rsName} => ${patternLabel(arm.pattern)}]`)
            }
          }
        } else {
          emitEdge(tr, `after ${tr.delay}`)
        }
      }
      for (const inv of state.invokes) {
        const prefix = inv.child
          ? `invoke ${inv.alias}: ${inv.child} `
          : state.completions.length && inv.actor
            ? `invoke ${inv.actor.$refText} `
            : ""
        for (const br of inv.branches) emitEdge(br, prefix + br.kind)
      }
    } else if (isParallelState(state)) {
      lines.push(`${indent}state ${from} {`)
      state.regions.forEach((region, idx) => {
        if (idx > 0) {
          lines.push(`${indent}    --`)
        }
        if (region.initial?.ref) {
          lines.push(
            `${indent}    [*] --> ${id(region.initial.ref)}${inputLabel(region.initialArgs, " : ")}`,
          )
        }
        for (const child of region.children) {
          emitState(child, `${indent}    `)
        }
      })
      lines.push(`${indent}}`)
    }
    for (const edge of state.completions) emitEdge(edge, "onDone")
  }

  for (const s of machine.states) {
    emitState(s, "    ")
  }

  return lines.join("\n") + "\n"
}

function inputLabel(args: ValueExpr[], separator: string): string {
  return args.length ? `${separator}input(${args.map(valueLabel).join(", ")})` : ""
}

function edgeLabel({ actions, assignments, targetArgs }: Edge): string {
  const patch = assignments.length ? ` / assign ${assignments.map((a) => a.name).join(", ")}` : ""
  const effects = actions.length
    ? ` / action ${actions.map((a) => a.action.$refText).join(", ")}`
    : ""
  return inputLabel(targetArgs, " / ") + patch + effects
}

function valueLabel(output: ValueExpr): string {
  switch (output.$type) {
    case "NullValue":
      return "null"
    case "LiteralValue":
      return isStringLiteral(output.value) ? "string" : renderLiteralText(output.value)
    case "CallOrPathValue":
      return output.isCall ? `${output.path}(...)` : output.path
  }
}

function patternLabel(pattern: Pattern): string {
  if (isWildcardPattern(pattern)) return "_"
  if (isLiteralPattern(pattern)) {
    if (pattern.isNull) return "null"
    return pattern.value ? renderLiteralText(pattern.value) : "?"
  }
  if (isRecordPattern(pattern)) {
    return `{ ${pattern.fields.map((f) => f.name).join(", ")} }`
  }
  if (isConstructorPattern(pattern)) {
    return pattern.name
  }
  return "?"
}

function renderLiteralText(lit: Literal): string {
  if (isStringLiteral(lit)) return JSON.stringify(lit.value)
  if (isNumberLiteral(lit)) return lit.negative ? `-${lit.value}` : String(lit.value)
  if (isBooleanLiteral(lit)) return lit.value
  return "undefined"
}
