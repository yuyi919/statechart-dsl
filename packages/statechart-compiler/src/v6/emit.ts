import type { CallIR, EdgeIR, MachineIR, ModuleIR, StateIR, TransitionIR } from "../ir/model.js"
import { emitType, fields, unsupported, value } from "./types.js"

function args(machine: MachineIR, call: CallIR) {
  const params = call.args.map((arg) => value(arg, call))
  if (machine.context.length) params.push("{ context, event }")
  return params
}

function actions(machine: MachineIR, calls: CallIR[]) {
  return calls.map(
    (call) => `enqueue(${["impl.actions." + call.name, ...args(machine, call)].join(", ")})`,
  )
}

function renderEdge(machine: MachineIR, edge: EdgeIR) {
  const body = [
    ...actions(machine, edge.actions),
    `return { target: "#${machine.name}.${edge.target}" }`,
  ].join("\n")
  if (!edge.guard) return body
  return `if (impl.guards.${edge.guard.name}(${args(machine, edge.guard).join(", ")})) {\n${body}\n}`
}

function params(machine: MachineIR, key?: string) {
  const event = machine.events.find((e) => e.name === key)
  const type = event ? `{ type: "${event.name}" } & ${fields(event.params)}` : "{ type: string }"
  return `{ context, ${event ? "event" : "event: $raw"} }: { context: $${machine.name}Context, event: ${type} }, enqueue: $Enqueue`
}

function block(parts: string[]): string {
  if (!parts.length) return "{}"
  return "{\n" + parts.join(",\n").replace(/^/gm, "  ") + "\n}"
}

function stateConfig(machine: MachineIR, state: StateIR): string {
  if (Object.hasOwn(Object.prototype, state.name)) unsupported(state, state.name)
  if (state.invokes.length) unsupported(state, "invoke")
  const sections: string[] = []
  if (state.kind === "final" || state.kind === "parallel") sections.push(`type: "${state.kind}"`)
  if (state.initial) sections.push(`initial: "${state.initial}"`)
  if (state.children.length)
    sections.push("states: " + block(state.children.map((child) => stateConfig(machine, child))))
  for (const hook of ["entry", "exit"] as const) {
    if (state[hook].length)
      sections.push(
        `${hook}: (${params(machine)}) => {\nconst event = $event($raw)\n${actions(machine, state[hook]).join("\n")}\n}`,
      )
  }
  // Calling enqueue selects a transition, so declining every branch must queue nothing.
  const on = new Map<string, TransitionIR[]>()
  const after = new Map<string, TransitionIR[]>()
  for (const edge of state.transitions) {
    const table = edge.kind === "after" ? after : on
    const key = edge.kind === "after" ? String(edge.delayMs) : edge.event
    const group = table.get(key) ?? []
    group.push(edge)
    table.set(key, group)
  }
  for (const [trigger, table] of [
    ["on", on],
    ["after", after],
  ] as const) {
    if (!table.size) continue
    const handlers = Array.from(table, ([key, group]) => {
      const body = group.map((edge) => {
        if (edge.kind === "match") unsupported(edge, "match")
        return renderEdge(machine, edge)
      })
      return `${key}: (${params(machine, trigger === "on" ? key : undefined)}) => {\n${trigger === "after" ? "const event = $event($raw)\n" : ""}${body.join("\n")}\n}`
    })
    sections.push(trigger + ": " + block(handlers))
  }
  return state.name + ": " + block(sections)
}

function contextConfig(machine: MachineIR) {
  const entries = machine.context.map((field) => {
    if (field.name === "__proto__") unsupported(field, field.name)
    if (field.defaultValue) {
      if (field.defaultValue.kind !== "literal") unsupported(field, "non-literal defaults")
      return field.name + ": " + value(field.defaultValue, field)
    }
    switch (emitType(field.type, field)) {
      case "string":
        return field.name + ': ""'
      case "number":
        return field.name + ": 0"
      case "boolean":
        return field.name + ": false"
      default:
        return unsupported(field, "missing context default for " + field.name)
    }
  })
  return `context: (): $${machine.name}Context => (${block(entries)}),`
}

function emitMachine(machine: MachineIR) {
  if (machine.facts.length || machine.rulesets.length || machine.types.length)
    unsupported(machine, "facts, rulesets or machine-local types")
  if (!machine.initial) unsupported(machine, "missing initial")
  const actions = machine.slots.filter((slot) => slot.kind === "action")
  const guards = machine.slots.filter((slot) => slot.kind === "guard")
  const actor = machine.slots.find((slot) => slot.kind === "actor")
  if (actor) unsupported(actor, "actor slots")
  const { name } = machine
  for (const key of [...machine.events, ...machine.slots]) {
    if (Object.hasOwn(Object.prototype, key.name)) unsupported(key, key.name)
  }
  // The DSL excludes $ in identifiers. Keep helper and generic names distinct
  // from user aliases even inside the configuration factory.
  const groups = []
  const results = actions.map((_, i) => "$R" + i)
  const generic = results.length ? "<" + results.join(", ") + ">" : ""
  for (const [kind, slots] of [
    ["actions", actions],
    ["guards", guards],
  ] as const) {
    if (!slots.length) continue
    const callbacks = slots.map((slot, i) => {
      const params = slot.params.map((p, index) => `arg${index}: ${emitType(p.type, p)}`)
      if (machine.context.length)
        params.push(
          `scope: { context: { readonly [K in keyof $${name}Context]: $${name}Context[K] }, event: { type: string } }`,
        )
      const result =
        slot.kind === "guard" ? "boolean" : `$R${i} & ([$R${i}] extends [void] ? void : never)`
      return `${slot.name}: (${params.join(", ")}) => ${result}`
    })
    groups.push(`${kind}: { ${callbacks.join("; ")} }`)
  }
  const checks = machine.slots.map((slot) => {
    const group = slot.kind + "s"
    return `if (typeof impl?.${group}?.${slot.name} !== "function") throw new TypeError("${name} requires ${group}.${slot.name}")`
  })
  const events = machine.events.map((event) => `${event.name}: $types<${fields(event.params)}>()`)
  return `
type $${name}Context = ${fields(machine.context)}
type $${name}Implementations${generic} = {
  ${groups.join("\n  ")}
}

function config${name}${generic}(impl: $${name}Implementations${generic}) {
  return {
    id: "${name}",
    ${contextConfig(machine)}
    initial: "${machine.initial}",
    states: {
      ${machine.states.map((state) => stateConfig(machine, state)).join(",\n      ")}
    }
  } as const
}

export function implement${name}${generic}(impl: $${name}Implementations${generic}) {
  ${checks.join("\n  ")}
  return $setup({
    schemas: { context: $types<$${name}Context>(), events: { ${events.join(", ")} } },
  }).createMachine(config${name}(impl))
}
`
}

// Public type aliases become bindings in an ES module.
const reservedTypes = new Set(
  `any await bigint boolean break case catch class const continue debugger default delete do
   else enum export extends false finally for function if implements import in instanceof
   interface let never new null number object package private protected public return static
   string super switch symbol this throw true try typeof undefined unknown var void while with yield`.split(
    /\s+/,
  ),
)

export function emitSource(ir: ModuleIR) {
  if (!ir.machines.length) throw new Error("emit-pkg requires at least one machine")
  const types = ir.types.map((t) => {
    if (t.kind !== "type") unsupported(t, t.kind)
    if (reservedTypes.has(t.name)) unsupported(t, "reserved type name " + t.name)
    return `export type ${t.name} = ${emitType(t.type, t)}`
  })
  return `import { setup as $setup, types as $types } from "xstate"

// The DSL exposes the v5 timer name to guards, transitions and state hooks.
function $event(event: { type: string }) {
  if (event.type === "xstate.after" && "delay" in event && "stateId" in event) {
    return { type: "xstate.after." + event.delay + "." + event.stateId }
  }
  return event
}

type $Enqueue = <Args extends unknown[]>(action: (...args: Args) => void, ...args: Args) => void
${types.join("\n")}
${ir.machines.map(emitMachine).join("")}`
}
