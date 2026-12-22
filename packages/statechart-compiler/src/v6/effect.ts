import type { MachineIR, SlotIR } from "../ir/model.js"
import { operationContract } from "../ir/model.js"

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
  return `import { types as $types, type AnyActorRef as $Self } from "xstate"
import { setupEffect as $setup, createEffectLogic as $createEffectLogic, type EffectFailure as $Failure, type ActorScope as $ActorScope } from "@xstate/effect"
import { Effect as $Effect, type Scope as $Scope } from "effect"
${imports.join("\n")}

function $background<R>(effect: void | $Effect.Effect<void, never, R>) {
  return effect ?? $Effect.void
}`
}

type Action = Extract<SlotIR, { kind: "action" }>

// Scope and ActorScope are supplied by the adapter. A synchronous action has
// no inference candidate for R, so default to never rather than its upper bound.
export function effectGenerics(machine: MachineIR, aliases: ReadonlyMap<string, MachineIR>) {
  const constraints = new Map<string, string>()
  for (const [alias, child] of aliases)
    constraints.set(
      `$Child$${alias}`,
      `globalThis.ReturnType<typeof implement${child.name}Effect> = never`,
    )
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
  return constraints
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
    schemas.push(`${name}: { params: $types<${params}>() }`)
    sources.push(`${name}: ({ value }: ${params}) => $background(impl.actions.${name}(...value))`)
    callbacks.push(`${name}: (args: ${params} & { self: $Self }) => void`)
  }
  return {
    schema: `actions: { ${schemas.join(", ")} }`,
    sources: `actions: { ${sources.join(", ")} },`,
    type: `type $${machine.name}Actions = { ${callbacks.join("; ")} }\n`,
  }
}
