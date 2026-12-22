import type {
  CallIR,
  MachineIR,
  ModuleIR,
  ParamIR,
  SourceSpan,
  StateIR,
  TypeIR,
} from "../ir/model.js"

function unsupported(node: { source: SourceSpan }, feature: string): never {
  throw new Error(`${node.source.uri}:${node.source.line}: emit-pkg does not support ${feature}`)
}

function emitType(type: TypeIR, owner: { source: SourceSpan }): string {
  switch (type.kind) {
    case "named":
      if (type.args.length) unsupported(owner, "generic types")
      return type.name
    case "literal":
      return JSON.stringify(type.value)
    case "array":
      return `(${emitType(type.element, owner)})[]`
    case "union":
      return type.members.map((t) => emitType(t, owner)).join(" | ")
    case "record":
      return fields(type.fields)
  }
}

function fields(params: (ParamIR & { optional?: boolean })[]) {
  if (!params.length) return "{}"
  return `{ ${params.map((p) => `${p.name}${p.optional ? "?" : ""}: ${emitType(p.type, p)}`).join(", ")} }`
}

function args(call: CallIR, event: boolean) {
  return call.args.map((arg) => {
    if (arg.kind === "literal") return JSON.stringify(arg.value)
    if (event && arg.kind === "path" && arg.path.startsWith("event.")) return arg.path
    return unsupported(call, "arguments other than literals and event fields")
  })
}

function stateConfig(machine: MachineIR, state: StateIR) {
  if (state.children.length || state.kind === "parallel" || state.kind === "region")
    unsupported(state, "nested states")
  if (state.invokes.length || state.entry.length || state.exit.length)
    unsupported(state, "invoke, entry or exit")
  if (state.kind === "final") return `${state.name}: { type: "final" }`
  const on = new Map<string, string>()
  const after = new Map<string, string>()
  for (const edge of state.transitions) {
    if (edge.kind === "match") unsupported(edge, "match")
    const event =
      edge.kind === "event" ? machine.events.find((e) => e.name === edge.event) : undefined
    const table = edge.kind === "event" ? on : after
    const key = edge.kind === "event" ? edge.event : String(edge.delayMs)
    if (table.has(key)) unsupported(edge, "multiple branches on the same trigger")
    const body = []
    if (edge.guard)
      body.push(
        `if (!impl.guards.${edge.guard.name}(${args(edge.guard, !!event).join(", ")})) return`,
      )
    for (const action of edge.actions) {
      body.push(`enqueue(${["impl.actions." + action.name, ...args(action, !!event)].join(", ")})`)
    }
    body.push(`return { target: ${JSON.stringify(edge.target)} }`)
    const param = event
      ? `{ event }: { event: { type: "${event.name}" } & ${fields(event.params)} }`
      : "_: unknown"
    table.set(
      key,
      `${key}: (${param}, enqueue: $Enqueue) => {
            ${body.join("\n            ")}
          }`,
    )
  }
  const sections = []
  for (const [trigger, table] of [
    ["on", on],
    ["after", after],
  ] as const) {
    if (table.size)
      sections.push(`${trigger}: {
          ${[...table.values()].join(",\n          ")}
        }`)
  }
  return sections.length
    ? `${state.name}: {
        ${sections.join(",\n        ")}
      }`
    : `${state.name}: {}`
}

function emitMachine(machine: MachineIR) {
  if (
    machine.context.length ||
    machine.facts.length ||
    machine.rulesets.length ||
    machine.types.length
  )
    unsupported(machine, "context, facts, rulesets or machine-local types")
  if (!machine.initial) unsupported(machine, "missing initial")
  const actions = machine.slots.filter((slot) => slot.kind === "action")
  const guards = machine.slots.filter((slot) => slot.kind === "guard")
  const actor = machine.slots.find((slot) => slot.kind === "actor")
  if (actor) unsupported(actor, "actor slots")
  const { name } = machine
  for (const key of [...machine.events, ...machine.slots, ...machine.states]) {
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
type $${name}Implementations${generic} = {
  ${groups.join("\n  ")}
}

function config${name}${generic}(impl: $${name}Implementations${generic}) {
  return {
    id: "${name}",
    initial: "${machine.initial}",
    states: {
      ${machine.states.map((state) => stateConfig(machine, state)).join(",\n      ")}
    }
  } as const
}

export function implement${name}${generic}(impl: $${name}Implementations${generic}) {
  ${checks.join("\n  ")}
  return $setup({
    schemas: { events: { ${events.join(", ")} } },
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

type $Enqueue = <Args extends unknown[]>(action: (...args: Args) => void, ...args: Args) => void
${types.join("\n")}
${ir.machines.map(emitMachine).join("")}`
}
