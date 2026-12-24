import { operationContract } from "../ir/model.js"
import type { stateScope } from "./state.js"
import type { InvokeBranchIR, InvokeIR, MachineIR, SlotIR, ModuleIR, StateIR } from "../ir/model.js"
import { emitType, enqueueType, fields, schema, unsupported, typedValue } from "./types.js"

type Actor = Extract<SlotIR, { kind: "actor" }>

function actors(machine: MachineIR) {
  return machine.slots.filter((slot): slot is Actor => slot.kind === "actor")
}

function output(actor: Actor, machine: MachineIR) {
  const result = operationContract(actor).success
  const name = emitType(result, actor, machine)
  // A type alias or union can also hide a promise. Keep simple outputs compact.
  return result.kind === "union" ||
    (result.kind === "named" &&
      !["string", "number", "boolean", "void", "unknown", "any"].includes(name))
    ? `globalThis.Awaited<${name}>`
    : name
}

function failureType(actor: Actor, machine: MachineIR) {
  // Only an explicit failure type can reference a machine-local declaration.
  return emitType(operationContract(actor).failure, actor, actor.failure ? machine : undefined)
}

function input(actor: Actor, machine: MachineIR) {
  return "[" + actor.params.map((p) => emitType(p.type, p, machine)).join(", ") + "]"
}

export function actorCallbacks(machine: MachineIR, effect: boolean): string[] {
  return actors(machine).map((actor) => {
    const params = actor.params.map((p, i) => `arg${i}: ${emitType(p.type, p, machine)}`)
    if (effect) {
      const failure = failureType(actor, machine)
      return `${actor.name}: (${params.join(", ")}) => $Effect.Effect<${output(actor, machine)}, ${failure}, $actor$${actor.name}>`
    }
    params.push("signal: globalThis.AbortSignal")
    return `${actor.name}: (${params.join(", ")}) => globalThis.Promise<${output(actor, machine)}>`
  })
}

export function actorSources(machine: MachineIR, effect: boolean): string[] {
  if (effect)
    return actors(machine).map(
      (actor) =>
        `${actor.name}: /*#__PURE__*/ $createEffectLogic({
      schemas: { input: ${schema(input(actor, machine))} },
      effect: ({ input }) => impl.actors.${actor.name}(...input)
    })`,
    )

  return actors(machine).map(
    (actor) =>
      `${actor.name}: /*#__PURE__*/ $createAsyncLogic<${output(actor, machine)}, ${input(actor, machine)}>({
      run: ({ input, signal }) => impl.actors.${actor.name}(...input, signal)
    })`,
  )
}

// A state can be entered by different events. A payload field may be absent
// or declared with different types on the events that carry it.
export function eventPayload(machine: MachineIR): string {
  const fields = new Map<string, Set<string>>()
  for (const event of [...machine.events, ...(machine.internalEvents ?? [])]) {
    for (const param of event.params) {
      if (param.name === "type") continue
      const variants = fields.get(param.name) ?? new Set<string>()
      variants.add(emitType(param.type, param, machine))
      fields.set(param.name, variants)
    }
  }
  return Array.from(fields, ([name, variants]) => `, ${name}?: ${[...variants].join(" | ")}`).join(
    "",
  )
}

type Child = Extract<InvokeIR, { child: string }>

// The DSL excludes "$". An actor and a child alias may share a spelling.
function childKey(alias: string) {
  return "$child$" + alias
}

export function childBindings(
  aliases: ReadonlyMap<string, MachineIR>,
  parent: MachineIR,
  children?: ReadonlyMap<string, string>,
) {
  const callbacks = []
  const sources = []
  for (const [alias, child] of aliases) {
    const type = children?.get(alias) ?? `globalThis.ReturnType<typeof implement${child.name}>`
    callbacks.push(`${alias}: ${type}`)
    sources.push(
      `${childKey(alias)}: $child(impl?.children?.${alias}, "${child.name}", "${parent.name} requires children.${alias}")`,
    )
  }
  return { callbacks, sources }
}

export function childAliases(states: Iterable<StateIR>, ir: ModuleIR) {
  const aliases = new Map<string, MachineIR>()
  for (const state of states) {
    for (const invoke of state.invokes) {
      if (!("child" in invoke)) continue
      const child = ir.machines.find((m) => m.name === invoke.child)
      if (!child) unsupported(invoke, "unresolved child " + invoke.child)
      aliases.set(invoke.alias, child)
    }
  }
  return aliases
}

function childCall(
  machine: MachineIR,
  child: MachineIR,
  invoke: Child,
  types: ModuleIR["types"],
  state: ReturnType<typeof stateScope>,
) {
  const callerTypes = [...machine.types, ...types]
  const childTypes = [...child.types, ...types]
  const entries = invoke.inputs.map((field) => {
    const expected = child.input?.find((p) => p.name === field.name)
    if (!expected) unsupported(field, "unknown input " + field.name)
    const arg = typedValue(
      field.value,
      machine,
      callerTypes,
      expected.type,
      machine.name + "." + invoke.alias + "." + field.name,
      state.bindings,
      undefined,
      childTypes,
    )
    return `["${field.name}"]: ${arg}`
  })
  return {
    src: childKey(invoke.alias),
    input: child.input ? `${fields(child.input, child)} => ({ ${entries.join(", ")} })` : undefined,
    error: "unknown",
    output: child.output ? emitType(child.output, child, child) : "unknown",
  }
}

function actorCall(
  machine: MachineIR,
  invoke: Extract<InvokeIR, { actor: string }>,
  types: ModuleIR["types"],
  state: ReturnType<typeof stateScope>,
) {
  const actor = actors(machine).find((slot) => slot.name === invoke.actor)
  if (!actor) unsupported(invoke, "unresolved actor " + invoke.actor)
  const visibleTypes = [...machine.types, ...types]
  const args = invoke.args.map((arg, i) =>
    typedValue(
      arg,
      machine,
      visibleTypes,
      actor.params[i]!.type,
      machine.name + "." + actor.name,
      state.bindings,
    ),
  )
  return {
    src: actor.name,
    input: `${input(actor, machine)} => [${args.join(", ")}]`,
    output: output(actor, machine),
    error: `$Failure<${failureType(actor, machine)}>`,
  }
}

export function emitInvokes(
  machine: MachineIR,
  invokes: InvokeIR[],
  types: ModuleIR["types"],
  aliases: ReadonlyMap<string, MachineIR>,
  state: ReturnType<typeof stateScope>,
  renderEdge: (edge: InvokeBranchIR) => string,
  effect: boolean,
) {
  const calls = invokes.map((invoke) => {
    const call =
      "child" in invoke
        ? childCall(machine, aliases.get(invoke.alias)!, invoke, types, state)
        : actorCall(machine, invoke, types, state)
    const scope = (payload = "", enqueue = false) =>
      state.params(`{ type: string${payload} }`, false, enqueue)
    const parts = [`src: "${call.src}"`]
    if (call.input) parts.push(`input: (${scope(eventPayload(machine))}): ${call.input}`)
    for (const kind of ["onDone", "onError"] as const) {
      const branches = invoke.branches.filter((edge) => edge.kind === kind)
      if (!branches.length) continue
      const result =
        kind === "onDone" ? "output: " + call.output : "error: " + (effect ? call.error : "unknown")
      const body = branches.map((edge) => renderEdge(edge)).join("\n")
      parts.push(
        `${kind}: (${scope(", " + result, true)}, enqueue: ${enqueueType(machine)}) => {\n${body}\n}`,
      )
    }
    return "{\n" + parts.join(",\n") + "\n}"
  })
  return "invoke: [" + calls.join(",\n") + "]"
}
