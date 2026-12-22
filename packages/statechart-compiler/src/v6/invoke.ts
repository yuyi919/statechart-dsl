import type { EdgeIR, InvokeIR, MachineIR, SlotIR } from "../ir/model.js"
import { emitType, unsupported, value } from "./types.js"

type Actor = Extract<SlotIR, { kind: "actor" }>

function actors(machine: MachineIR) {
  return machine.slots.filter((slot): slot is Actor => slot.kind === "actor")
}

function output(actor: Actor, machine: MachineIR) {
  const type = actor.returnType
  // As in v5, both T and Promise<T> describe an asynchronous result T.
  if (type.kind === "named" && type.name === "Promise" && type.args.length === 1)
    return emitType(type.args[0]!, actor, machine)
  return emitType(type, actor, machine)
}

function input(actor: Actor, machine: MachineIR) {
  return "[" + actor.params.map((p) => emitType(p.type, p, machine)).join(", ") + "]"
}

export function actorCallbacks(machine: MachineIR): string[] {
  return actors(machine).map((actor) => {
    const params = actor.params.map((p, i) => `arg${i}: ${emitType(p.type, p, machine)}`)
    params.push("signal: globalThis.AbortSignal")
    return `${actor.name}: (${params.join(", ")}) => globalThis.Promise<${output(actor, machine)}>`
  })
}

export function actorSources(machine: MachineIR): string[] {
  return actors(machine).map(
    (actor) =>
      `${actor.name}: $createAsyncLogic<${output(actor, machine)}, ${input(actor, machine)}>({
      run: ({ input, signal }) => impl.actors.${actor.name}(...input, signal)
    })`,
  )
}

export function emitInvokes(
  machine: MachineIR,
  invokes: InvokeIR[],
  renderEdge: (edge: EdgeIR, bindings: ReadonlyMap<string, string>) => string,
) {
  const sources = actors(machine)
  const calls = invokes.map((invoke) => {
    const actor = sources.find((slot) => slot.name === invoke.actor)
    if (!actor) unsupported(invoke, "unresolved actor " + invoke.actor)
    const args = invoke.args.map((arg) => value(arg, invoke, machine))
    const scope = (payload = "") =>
      `{ context: $${machine.name}Context, event: { type: string${payload} } }`
    const parts = [
      `src: "${actor.name}"`,
      `input: ({ context, event }: ${scope()}): ${input(actor, machine)} => [${args.join(", ")}]`,
    ]
    for (const kind of ["onDone", "onError"] as const) {
      const branches = invoke.branches.filter((edge) => edge.kind === kind)
      if (!branches.length) continue
      const result = kind === "onDone" ? "output: " + output(actor, machine) : "error: unknown"
      const body = branches.map((edge) => renderEdge(edge, new Map())).join("\n")
      parts.push(
        `${kind}: ({ context, event }: ${scope(", " + result)}, enqueue: $Enqueue) => {\n${body}\n}`,
      )
    }
    return "{\n" + parts.join(",\n") + "\n}"
  })
  return "invoke: [" + calls.join(",\n") + "]"
}
