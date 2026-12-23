import type { MachineIR, StateIR, ValueIR } from "../ir/model.js"
import { type Bindings, fields, schema, unsupported, value } from "./types.js"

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
  return { nodes, input, initial, contracted, setup: contracted.size ? `states: { ${tree} },` : "" }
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
