import {
  isBooleanLiteral,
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
  type Assignment,
  type ValueExpr,
  type Literal,
  type Machine,
  type Pattern,
  type StateNode,
} from "./generated/ast.js"

export function compileMachineToMermaid(machine: Machine): string {
  const lines: string[] = ["stateDiagram-v2"]

  if (machine.initial?.ref) {
    lines.push(`    [*] --> ${machine.initial.ref.name}`)
  }

  const emitState = (state: StateNode, indent: string) => {
    if (isFinalState(state)) {
      const output = state.output ? ` : output ${outputLabel(state.output)}` : ""
      lines.push(`${indent}${state.name} --> [*]${output}`)
      return
    }
    if (isCompoundState(state)) {
      if (state.children.length > 0) {
        lines.push(`${indent}state ${state.name} {`)
        if (state.initial?.ref) {
          lines.push(`${indent}    [*] --> ${state.initial.ref.name}`)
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
            const target = tr.body.target.ref?.name ?? "?"
            const guardTxt = tr.body.guard?.guard.ref ? ` [${tr.body.guard.guard.ref.name}]` : ""
            lines.push(
              `${indent}${state.name} --> ${target} : ${evName}${guardTxt}${assignmentLabel(tr.body.assignments)}`,
            )
          } else if (isMatchTransitionBody(tr.body)) {
            const rsName = tr.body.ruleset.ref?.name ?? "?"
            for (const arm of tr.body.arms) {
              const target = arm.target.ref?.name ?? "?"
              lines.push(
                `${indent}${state.name} --> ${target} : ${evName} [${rsName} => ${patternLabel(arm.pattern)}]${assignmentLabel(arm.assignments)}`,
              )
            }
          }
        } else {
          const target = tr.target.ref?.name ?? "?"
          const guardTxt = tr.guard?.guard.ref ? ` [${tr.guard.guard.ref.name}]` : ""
          lines.push(
            `${indent}${state.name} --> ${target} : after ${tr.delay}${guardTxt}${assignmentLabel(tr.assignments)}`,
          )
        }
      }
      for (const inv of state.invokes) {
        for (const br of inv.branches) {
          const target = br.target.ref?.name ?? "?"
          const guardTxt = br.guard?.guard.ref ? ` [${br.guard.guard.ref.name}]` : ""
          lines.push(
            `${indent}${state.name} --> ${target} : ${br.kind}${guardTxt}${assignmentLabel(br.assignments)}`,
          )
        }
      }
    } else if (isParallelState(state)) {
      lines.push(`${indent}state ${state.name} {`)
      state.regions.forEach((region, idx) => {
        if (idx > 0) {
          lines.push(`${indent}    --`)
        }
        if (region.initial?.ref) {
          lines.push(`${indent}    [*] --> ${region.initial.ref.name}`)
        }
        for (const child of region.children) {
          emitState(child, `${indent}    `)
        }
      })
      lines.push(`${indent}}`)
    }
  }

  for (const s of machine.states) {
    emitState(s, "    ")
  }

  return lines.join("\n") + "\n"
}

function assignmentLabel(assignments: Assignment[]): string {
  return assignments.length ? ` / assign ${assignments.map((a) => a.name).join(", ")}` : ""
}

function outputLabel(output: ValueExpr): string {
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
