import { eventReferences } from "./event-references.js"
import { unwrapRule } from "./numeric.js"
import { renderLiteral } from "./render-type.js"
import {
  isChoiceState,
  isCompoundState,
  isConstructorPattern,
  isDirectTransitionBody,
  isEventTransition,
  isFinalState,
  isHistoryState,
  isInternalEventsSection,
  type ActionCall,
  isLiteralPattern,
  isMatchTransitionBody,
  isNamedPatternArg,
  isParallelState,
  isRecordPattern,
  isStringLiteral,
  isWildcardPattern,
  type ChoiceArm,
  type MatchArm,
  type DirectTransitionBody,
  type InvokeBranch,
  type Guard,
  type CompletionTransition,
  type AfterTransition,
  type ValueExpr,
  type Machine,
  type Pattern,
  type RuleExpr,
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
  const crossEdges: string[] = []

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
    // Mermaid permits only one description for a composite state.
    const details: string[] = []
    const start = lines.length
    const emitEdge = (edge: Edge, label: string) => {
      const guard = "guard" in edge && edge.guard ? ` [${guardLabel(edge.guard)}]` : ""
      const caption = label + guard + edgeLabel(edge)
      if (!edge.target) {
        details.push(`targetless ${caption}`)
        return
      }
      const target = edge.target.ref
      const connection = `${from} --> ${id(target)} : ${caption}`
      // Mermaid treats both endpoints of a nested edge as children of that block.
      if (target && target.$container !== state.$container) crossEdges.push(`    ${connection}`)
      else lines.push(indent + connection)
    }
    if (isHistoryState(state)) {
      lines.push(`${indent}${from} : ${from} (history ${state.mode})`)
      lines.push(`${indent}${from} --> ${id(state.target.ref)} : fallback`)
      return
    }
    if (isFinalState(state)) {
      const output = state.output ? ` : output ${valueLabel(state.output)}` : ""
      lines.push(`${indent}${from} --> [*]${output}`)
      return
    }
    if (isChoiceState(state)) {
      lines.push(`${indent}state ${from} <<choice>>`)
      for (const arm of state.arms) {
        const label = `choice ${from} [${state.selector}${ruleArguments(state.args)} => ${armLabel(arm)}]`
        emitEdge(arm, label)
      }
      return
    }
    if (isCompoundState(state)) {
      if (state.params.length) details.push(`input ${state.params.map((p) => p.name).join(", ")}`)
      if (state.refinements.length)
        details.push(`where ${state.refinements.map((p) => p.name).join(", ")}`)
      for (const hook of state.entryExit) {
        if (hook.actions.some((a) => a.kind))
          details.push(`${hook.kind} ${actionLabel(hook.actions)}`)
      }
      if (state.children.length > 0) {
        lines.push(`${indent}state ${from} {`)
        const children = state.children.filter((child) => !isHistoryState(child))
        const initial = state.initial?.ref ?? (children.length === 1 ? children[0] : undefined)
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
          for (const { ref: event } of eventReferences(tr)) {
            const evName =
              event && isInternalEventsSection(event.$container)
                ? `internal ${event.name}`
                : (event?.name ?? "?")
            if (isDirectTransitionBody(tr.body)) {
              emitEdge(tr.body, evName)
            } else if (isMatchTransitionBody(tr.body)) {
              const rsName = tr.body.ruleset.ref?.name ?? "?"
              for (const arm of tr.body.arms) {
                emitEdge(
                  arm,
                  `${evName} [${rsName}${ruleArguments(tr.body.args)} => ${armLabel(arm)}]`,
                )
              }
            }
          }
        } else {
          emitEdge(tr, `${tr.timeout ? "timeout" : "after"} ${tr.delay}`)
        }
      }
      for (const inv of state.invokes) {
        const prefix = inv.child
          ? `invoke ${inv.alias}: ${inv.child} `
          : state.completions.length && inv.actor
            ? `invoke ${inv.actor.$refText} `
            : ""
        for (const br of inv.branches) {
          if (!br.selector) emitEdge(br, prefix + br.kind)
          else {
            const guard = br.guard ? ` [${guardLabel(br.guard)}]` : ""
            for (const arm of br.arms)
              emitEdge(arm, `${prefix}${br.kind}${guard} [${br.selector} => ${armLabel(arm)}]`)
          }
        }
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
    if (state.tags.length) details.unshift(`tags ${state.tags.map(tagLabel).join(", ")}`)
    if (details.length)
      lines.splice(start, 0, `${indent}${from} : ${from} (${details.join(" / ")})`)
    // A leaf with only cross-boundary edges still belongs to its original block.
    if (lines.length === start && state.$container !== machine) lines.push(indent + from)
  }

  for (const s of machine.states) {
    emitState(s, "    ")
  }

  return lines.concat(crossEdges).join("\n") + "\n"
}

function inputLabel(args: ValueExpr[], separator: string): string {
  return args.length ? `${separator}input(${args.map(valueLabel).join(", ")})` : ""
}

// Never copy comments or arbitrary strings into a diagram.
function guardLabel(guard: Guard, nested = false): string {
  switch (guard.$type) {
    case "PureGuardCall":
      return guard.path + "(" + guard.args.map(valueLabel).join(", ") + ")"
    case "GuardCall":
      return (
        "guard " +
        guard.guard.$refText +
        (nested && guard.args.length ? `(${guard.args.map(valueLabel).join(", ")})` : "")
      )
    case "RulesetGuard":
      return `ruleset ${guard.ruleset.$refText}${ruleArguments(guard.args)}`
    case "GuardUnaryNot":
      return (guard.op === "!" ? "!" : "not ") + guardLabel(guard.operand, true)
    case "GuardGroup":
      return `(${guardLabel(guard.operand, true)})`
    case "GuardBinaryExpr":
      return `${guardLabel(guard.left, true)} ${guard.op} ${guardLabel(guard.right, true)}`
  }
}

function tagLabel(tag: string): string {
  // Keep arbitrary tag text on one line and out of Mermaid syntax.
  return tag.replace(/[^\p{L}\p{N}_-]/gu, (c) => `#${c.codePointAt(0)};`)
}

function actionLabel(actions: ActionCall[]): string {
  return actions.map((a) => `${a.kind ?? "action"} ${a.action.$refText}`).join(", ")
}

function edgeLabel(edge: Edge): string {
  const { actions, assignments, targetArgs } = edge
  const reenter = "reenter" in edge && edge.reenter ? " / reenter" : ""
  const patch = assignments.length ? ` / assign ${assignments.map((a) => a.name).join(", ")}` : ""
  const effects = actions.length ? ` / ${actionLabel(actions)}` : ""
  return inputLabel(targetArgs, " / ") + reenter + patch + effects
}

function ruleArguments(args: ValueExpr[]) {
  return args.length ? "(" + args.map(valueLabel).join(", ") + ")" : ""
}

function valueLabel(output: ValueExpr): string {
  switch (output.$type) {
    case "Arithmetic":
      return `${valueLabel(output.left)} ${output.op} ${valueLabel(output.right)}`
    case "Group":
      return `(${conditionLabel(output.nested)})`
    case "Negated":
      return `-${valueLabel(output.operand)}`
    case "NullValue":
      return "null"
    case "LiteralValue":
      return isStringLiteral(output.value) ? "string" : renderLiteral(output.value)
    case "CallOrPathValue":
      return output.isCall ? `${output.path}(...)` : output.path
  }
}

function armLabel(arm: MatchArm | ChoiceArm): string {
  return (
    patternLabel(arm.pattern) + (arm.whereClause ? ` if ${conditionLabel(arm.whereClause)}` : "")
  )
}

// Use the AST so comments, newlines and arbitrary value strings stay out of edge labels.
function conditionLabel(expr: RuleExpr): string {
  expr = unwrapRule(expr)
  switch (expr.$type) {
    case "RuleBinaryExpr":
      return `(${conditionLabel(expr.left)} ${expr.op} ${conditionLabel(expr.right)})`
    case "RuleUnaryNot":
      return `not (${conditionLabel(expr.operand)})`
    case "RuleCompareOrMatch": {
      const subject = valueLabel(expr.subject)
      if (expr.pattern)
        return (
          `${subject} is ${patternLabel(expr.pattern)}` +
          (expr.whereClause ? ` if ${conditionLabel(expr.whereClause)}` : "")
        )
      return expr.right ? `${subject} ${expr.compOp} ${valueLabel(expr.right)}` : subject
    }
  }
}

function patternLabel(pattern: Pattern): string {
  if (isWildcardPattern(pattern)) return "_"
  if (isLiteralPattern(pattern)) {
    if (pattern.isNull) return "null"
    return pattern.value ? renderLiteral(pattern.value) : "?"
  }
  if (isRecordPattern(pattern)) {
    const fields = pattern.fields.map((f) =>
      f.pattern ? `${f.name}: ${patternLabel(f.pattern)}` : f.name,
    )
    return `{ ${fields.join(", ")} }`
  }
  if (isConstructorPattern(pattern)) {
    if (!pattern.called) return pattern.name
    const args = pattern.args.map((arg) => {
      const label = patternLabel(arg.pattern)
      return isNamedPatternArg(arg) ? `${arg.fieldName}: ${label}` : label
    })
    return `${pattern.name}(${args.join(", ")})`
  }
  return "?"
}
