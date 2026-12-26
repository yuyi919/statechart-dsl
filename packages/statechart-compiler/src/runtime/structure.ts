import { eventReferences } from "../language/event-references.js"
import type { AstNode } from "langium"
import type { Machine, StateNode } from "../language/generated/ast.js"
import type { LiveDiagnostic } from "./live-types.js"

interface StructureDiagnostic {
  readonly code: "INVALID_SOURCE" | "IMPLEMENTATION_REQUIRED" | "UNSUPPORTED_STRUCTURE"
  readonly message: string
  readonly line: number
  readonly column: number
  readonly implementation?: string
}

type State = { type: "final" } | { on: Record<string, { target: string }> }

interface Definition {
  readonly id: string
  readonly initial: string
  readonly states: Record<string, State>
}

export type StructureReport = {
  readonly layer: "structure"
  readonly effectsExecuted: false
  readonly diagnostics: readonly StructureDiagnostic[]
} & (
  | { readonly dataOnly: false; readonly definition: null }
  | { readonly dataOnly: true; readonly definition: Definition }
)

// This is a projection of validated syntax, independent of the generated factory
// (which emits functions even for empty context and simple event handlers).
export function inspectStructure(
  machine: Machine,
  qualified: readonly [string, StateNode][],
  error?: LiveDiagnostic,
): StructureReport {
  const diagnostics: StructureDiagnostic[] = []
  const report = { layer: "structure", effectsExecuted: false, diagnostics } as const
  if (error) {
    const { line, column, message } = error
    diagnostics.push({ code: "INVALID_SOURCE", line, column, message })
    return { ...report, dataOnly: false, definition: null }
  }

  function location(node: AstNode) {
    const start = node.$cstNode!.range.start
    return { line: start.line + 1, column: start.character + 1 }
  }
  function unsupported(node: AstNode, feature: string) {
    diagnostics.push({
      code: "UNSUPPORTED_STRUCTURE",
      ...location(node),
      message: `Data-only projection does not support ${feature}.`,
    })
  }
  function requires(node: AstNode, implementation: string) {
    diagnostics.push({
      code: "IMPLEMENTATION_REQUIRED",
      ...location(node),
      implementation,
      message: `Runtime binding required for ${implementation}.`,
    })
  }

  if (!machine.initial) unsupported(machine, "machines without an initial state")
  if (machine.initialArgs.length) unsupported(machine, "initial arguments")
  for (const node of [...machine.factsSections, ...machine.rulesets]) unsupported(node, node.$type)
  for (const section of machine.sections) {
    switch (section.$type) {
      case "ActionsSection":
        for (const action of section.actions) requires(action, "actions." + action.name)
        break
      case "GuardsSection":
        for (const guard of section.guards) requires(guard, "guards." + guard.name)
        break
      case "ActorsSection":
        for (const actor of section.actors) requires(actor, "actors." + actor.name)
        break
      case "DelaysSection":
        for (const delay of section.delays) requires(delay, "delays." + delay.name)
        break
      case "EventsSection":
        for (const event of section.events) {
          if (event.params.length) unsupported(event, "event parameters")
          if (event.name in Object.prototype) unsupported(event, "reserved event keys")
        }
        break
      default:
        unsupported(section, section.$type)
    }
  }

  const states = new Map<string, State>()
  for (const [, state] of qualified) {
    if (state.name in Object.prototype) unsupported(state, "reserved state keys")
    if (state.$type === "FinalState") {
      if (state.output) unsupported(state, "final output")
      states.set(state.name, { type: "final" })
      continue
    }
    if (state.$type !== "CompoundState") {
      unsupported(state, state.$type)
      continue
    }
    if (state.children.length || state.initial) unsupported(state, "nested states")
    if (state.params.length || state.refinements.length) unsupported(state, "state contracts")
    if (state.tags.length) unsupported(state, "tags")
    for (const hook of state.entryExit) unsupported(hook, hook.kind)
    for (const edge of state.completions) unsupported(edge, "onDone")
    for (const invoke of state.invokes) {
      if (invoke.child) requires(invoke, "children." + invoke.alias)
      else unsupported(invoke, "invoke")
    }

    const on = new Map<string, { target: string }>()
    for (const edge of state.transitions) {
      if (edge.$type !== "EventTransition" || edge.body.$type !== "DirectTransitionBody") {
        unsupported(edge, edge.$type === "AfterTransition" ? "timed transitions" : "match")
        continue
      }
      const body = edge.body
      for (const { $refText: event } of eventReferences(edge)) {
        const features = [
          !body.target && "targetless transition",
          body.guard && "guard",
          body.reenter && "reentry",
          body.targetArgs.length && "target arguments",
          body.assignments.length && "assignments",
          body.actions.length && "actions",
          on.has(event) && "multiple handlers",
        ].filter(Boolean)
        if (!body.target || features.length) {
          unsupported(edge, `${features.join(", ")} on ${event}`)
          continue
        }
        on.set(event, { target: `#${machine.name}.${body.target.$refText}` })
      }
    }
    states.set(state.name, { on: Object.fromEntries(on) })
  }
  if (diagnostics.length || !machine.initial)
    return { ...report, dataOnly: false, definition: null }
  return {
    ...report,
    dataOnly: true,
    definition: {
      id: machine.name,
      initial: machine.initial.$refText,
      states: Object.fromEntries(states),
    },
  }
}
