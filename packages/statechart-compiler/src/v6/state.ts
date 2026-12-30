import type {
  MachineIR,
  StateIR,
  ValueIR,
  EdgeIR,
  TransitionIR,
  ParamIR,
  TypeDeclIR,
} from "../ir/model.js"
import {
  type Bindings,
  allowsUndefined,
  emitType,
  fields,
  schema,
  unsupported,
  value,
} from "./types.js"

// A setup with state contracts checks the complete target tree, including
// absolute #Machine.path references to nodes with no schema of their own.
export function stateContracts(machine: MachineIR, effect = false) {
  const nodes = new Map<string, StateIR>()
  const contracted = new Set<StateIR>()
  function visit(states: StateIR[], parent = ""): string {
    return states
      .map((state) => {
        const path = parent + state.name
        nodes.set(path, state)
        const entries = [`id: "${machine.name}.${path}"`]
        if (state.kind === "choice" || state.kind === "history")
          entries.push(`type: "${state.kind}"`)
        const schemas = []
        if (state.params) schemas.push(`input: ${schema(fields(state.params, machine))}`)
        if (state.refinements)
          schemas.push(`context: ${schema(fields(state.refinements, machine))}`)
        if (schemas.length) {
          contracted.add(state)
          entries.push(`schemas: { ${schemas.join(", ")} }`)
        }
        // beta.6 EffectSetupStateSchema needs a schemas or states property
        // even on leaves whose only metadata is an absolute target id.
        if (effect && !schemas.length && !state.children.length) entries.push("schemas: {}")
        if (state.children.length) entries.push(`states: { ${visit(state.children, path + ".")} }`)
        if (state.children.some((child) => contracted.has(child))) contracted.add(state)
        return `${state.name}: { ${entries.join(", ")} }`
      })
      .join(", ")
  }
  const tree = visit(machine.states)
  function input(path: string, args: ValueIR[], bindings?: Bindings) {
    const state = nodes.get(path)
    if (!state?.params || state.params.length !== args.length)
      unsupported(machine, "invalid input for " + path)
    const entries = state.params.map((param, i) => {
      if (param.name === "__proto__") unsupported(param, param.name)
      return param.name + ": " + value(args[i]!, state, machine, bindings)
    })
    return `{ ${entries.join(", ")} } satisfies ${fields(state.params, machine)}`
  }
  function initial(owner: MachineIR | StateIR, prefix = "") {
    if (!owner.initial) return ""
    const target = JSON.stringify(owner.initial)
    return owner.initialArgs
      ? `initial: { target: ${target}, input: ${input(prefix + owner.initial, owner.initialArgs)} }`
      : "initial: " + target
  }
  // In beta.14 a targetless result selects a handler without restarting an
  // ancestor (or a contracted self-transition) and losing active inputs.
  function target(path: string, edge: EdgeIR) {
    if (!edge.target) return
    const node = nodes.get(edge.target)
    const retain =
      !edge.reenter &&
      nodes.get(path)?.kind !== "choice" &&
      node &&
      (edge.target === path
        ? contracted.has(node)
        : node.params && path.startsWith(edge.target + "."))
    if (!retain) return `#${machine.name}.${edge.target}`
  }
  return {
    nodes,
    input,
    initial,
    contracted,
    target,
    setup: contracted.size ? `states: { ${tree} },` : "",
  }
}

// The data-driven simulator and the emitter use the same grouping and
// source order. A declined guard leaves the following handlers eligible.
export function transitionGroups(state: StateIR) {
  const on = new Map<string, TransitionIR[]>()
  const after = new Map<string, TransitionIR[]>()
  const timeouts: Extract<TransitionIR, { kind: "timeout" }>[] = []
  for (const edge of state.transitions) {
    if (edge.kind === "timeout") {
      timeouts.push(edge)
      continue
    }
    const table = edge.kind === "after" ? after : on
    const key = edge.kind === "after" ? (edge.delay ?? String(edge.delayMs)) : edge.event
    const group = table.get(key) ?? []
    group.push(edge)
    table.set(key, group)
  }
  return { on, after, timeouts }
}

export function contextDefault(field: ParamIR, visibleTypes: TypeDeclIR[], machine: MachineIR) {
  switch (emitType(field.type, field, machine)) {
    case "string":
      return ""
    case "number":
      return 0
    case "boolean":
      return false
    default:
      if (allowsUndefined(field.type, visibleTypes)) return undefined
      return unsupported(field, "missing context default for " + field.name)
  }
}

export type Contracts = ReturnType<typeof stateContracts>

export function stateScope(
  machine: MachineIR,
  state: StateIR,
  parentContext: string,
  namedActions = false,
) {
  const extra = namedActions ? ", actions: $actions, self: $self" : ""
  const types = namedActions ? `, actions: $${machine.name}Actions, self: $Self` : ""
  const context =
    parentContext + (state.refinements ? " & " + fields(state.refinements, machine) : "")
  const input = state.params ? ", input: " + fields(state.params, machine) : ""
  const bindings = new Map<string, string>()
  if (state.params) bindings.set("input", "input")
  return {
    context,
    bindings,
    params(eventType: string, raw = false, enqueue = false) {
      return `{ context, ${raw ? "event: $raw" : "event"}${input ? ", input" : ""}${enqueue ? extra : ""} }: { context: ${context}, event: ${eventType}${input}${enqueue ? types : ""} }`
    },
  }
}
