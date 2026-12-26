import type { MachineIR, SlotIR } from "../ir/model.js"
import { operationContract } from "../ir/model.js"
import { schema } from "./types.js"

export interface SourceOptions {
  core: string
  services?: ReadonlyMap<string, { module: string; export: string }>
}

export function effectImports(services: NonNullable<SourceOptions["services"]>) {
  const imports = Array.from(
    services,
    ([name, binding]) =>
      `import { ${binding.export} as $service$${name} } from ${JSON.stringify(binding.module)}
export { $service$${name} as ${name} }`,
  )
  return `import { types as $types, type AnyActorRef as $Self, type AnyStateMachine as $Machine } from "xstate"
import { setupEffect as $setup, createEffectLogic as $createEffectLogic, type EffectFailure as $Failure, type ActorScope as $ActorScope } from "@xstate/effect"
import { Effect as $Effect, type Scope as $Scope } from "effect"
${imports.join("\n")}

// XState beta.14 gives a local root a single address segment. The Effect host
// uses pure transitions (no address) and can run local children (nested addresses).
function $withEffectHost<T extends $Machine>(logic: T): T {
  const check = (scope: object | undefined) => {
    if (scope && "address" in scope && typeof scope.address === "string" && !scope.address.includes("/")) {
      throw new globalThis.TypeError(logic.id + " requires createEffectActor from @xstate/effect")
    }
  }
  const initialize = logic.initialTransition.bind(logic)
  logic.initialTransition = (input, scope) => {
    check(scope)
    return initialize(input, scope)
  }
  const start = logic.start?.bind(logic)
  if (start) logic.start = (snapshot, scope, options) => {
    if (options?.restored) check(scope)
    return start(snapshot, scope, options)
  }
  const provide = logic.provide.bind(logic)
  logic.provide = sources => $withEffectHost(provide(sources))
  return logic
}

function $background<R>(effect: void | $Effect.Effect<void, never, R>) {
  return effect ?? $Effect.void
}`
}

type Action = Extract<SlotIR, { kind: "action" }>

export interface EffectBinding {
  constraints: ReadonlyMap<string, string>
  children: ReadonlyMap<string, string>
}

// XState checks invoke.input against the exact child logic type. A generic
// subtype of that logic could narrow the input. Instantiate the child factory
// with fresh service parameters per alias, keeping its I/O concrete.
export function effectBindings(graph: ReadonlyMap<MachineIR, ReadonlyMap<string, MachineIR>>) {
  const bindings = new Map<MachineIR, EffectBinding>()
  function bind(machine: MachineIR): EffectBinding {
    const cached = bindings.get(machine)
    if (cached) return cached
    const constraints = new Map<string, string>()
    const children = new Map<string, string>()
    for (const [alias, child] of graph.get(machine)!) {
      const args = []
      for (const [key, bound] of bind(child).constraints) {
        const name = `$Child$${alias}${key}`
        constraints.set(name, bound)
        args.push(name)
      }
      const generic = args.length ? "<" + args.join(", ") + ">" : ""
      children.set(alias, `globalThis.ReturnType<typeof implement${child.name}Effect${generic}>`)
    }
    // Scope and ActorScope are supplied by the adapter. A synchronous action has
    // no inference candidate for R, so default to never rather than its upper bound.
    for (const slot of machine.slots) {
      if (slot.kind !== "actor" && slot.kind !== "action") continue
      const services =
        slot.kind === "actor" ? operationContract(slot).requirements : (slot.requirements ?? [])
      const available = [
        "$Scope.Scope",
        "$ActorScope",
        ...services.map((name) => "typeof $service$" + name + '["Identifier"]'),
      ]
      constraints.set(`$${slot.kind}$${slot.name}`, available.join(" | ") + " = never")
    }
    const binding = { constraints, children }
    bindings.set(machine, binding)
    return binding
  }
  for (const machine of graph.keys()) bind(machine)
  return bindings
}

// beta.6 needs self at runtime. Passing the original argument tuple also
// captures the context before assignments, as in the pure target.
export function effectActions(machine: MachineIR, actions: Action[]) {
  const schemas = []
  const sources = []
  const callbacks = []
  for (const { name } of actions) {
    const args = `globalThis.Parameters<$${machine.name}Implementations["actions"]["${name}"]>`
    const params = `{ value: ${args} }`
    schemas.push(`${name}: { params: ${schema(params)} }`)
    sources.push(`${name}: ({ value }: ${params}) => $background(impl.actions.${name}(...value))`)
    callbacks.push(`${name}: (args: ${params} & { self: $Self }) => void`)
  }
  return {
    schema: `actions: { ${schemas.join(", ")} }`,
    sources: `actions: { ${sources.join(", ")} },`,
    type: `type $${machine.name}Actions = { ${callbacks.join("; ")} }\n`,
  }
}
