import {
  effectActions,
  effectBindings,
  type EffectBinding,
  effectImports,
  type SourceOptions,
} from "./effect.js"
import { type Contracts, stateContracts, stateScope } from "./state.js"
import {
  actorCallbacks,
  actorSources,
  childAliases,
  childBindings,
  emitInvokes,
  eventPayload,
} from "./invoke.js"
import {
  machineHelpers,
  emitRules,
  emitMatch,
  emitChoice,
  guardUsage,
  comparisonOperand,
} from "./rules.js"
import { ruleCallFrame } from "./rule-api.js"
import { checkedScalar } from "./numeric.js"
import { numericLocation } from "../language/numeric.js"
import { hasGuardDefault } from "../ir/model.js"
import type {
  CallIR,
  EdgeIR,
  GuardIR,
  MachineIR,
  ModuleIR,
  StateIR,
  TransitionIR,
} from "../ir/model.js"
import {
  allowsUndefined,
  type Bindings,
  emitType,
  enqueueType,
  eventType,
  eventUnion,
  fields,
  defaultGuardName,
  hostScope,
  schema,
  pathSegments,
  typedValue,
  unsupported,
  value,
} from "./types.js"

function args(
  machine: MachineIR,
  call: CallIR,
  bindings?: Bindings,
  hookTypes?: ModuleIR["types"],
) {
  const slot = hookTypes && machine.slots.find((s) => s.kind === "action" && s.name === call.name)
  const params = call.args.map((arg, i) =>
    hookTypes && slot
      ? typedValue(
          arg,
          machine,
          hookTypes,
          slot.params[i]?.type,
          machine.name + "." + call.name,
          bindings,
        )
      : value(arg, call, machine, bindings),
  )
  if (machine.context.length) params.push("{ context, event }")
  return params
}

function actions(
  machine: MachineIR,
  calls: CallIR[],
  effect: boolean,
  bindings?: Bindings,
  hookTypes?: ModuleIR["types"],
) {
  return calls.map((call) => {
    if (!call.kind) {
      const params = args(machine, call, bindings, hookTypes)
      if (effect)
        return `enqueue($actions.${call.name}, { self: $self, value: [${params.join(", ")}] })`
      return `enqueue(${["impl.actions." + call.name, ...params].join(", ")})`
    }
    const protocol = call.kind === "raise" ? machine.internalEvents : machine.emitted
    const event = protocol?.find((e) => e.name === call.name)
    if (!event || event.params.length !== call.args.length)
      unsupported(call, "invalid " + call.kind + " " + call.name)
    // Optional fields such as event.constructor must not fall back to inherited
    // properties. Keep ordinary paths on the strict property-access code path.
    function ownPath(path: string) {
      const [root, ...keys] = pathSegments(path, bindings)
      if (!root || !keys.some((key) => Object.hasOwn(Object.prototype, key))) return
      const base = bindings?.get(root) ?? (root === "ctx" ? "context" : root)
      if (!bindings?.has(root) && !["context", "event", "facts"].includes(base)) return
      return keys.reduce((ref, key) => `$field(${ref}, "${key}")`, base)
    }
    const payload = event.params.map(
      (param, i) =>
        `["${param.name}"]: ${value(call.args[i]!, call, machine, bindings, { resolvePath: ownPath })}`,
    )
    return `enqueue.${call.kind}({ ${[`type: "${event.name}"`, ...payload].join(", ")} })`
  })
}

function renderEdge(
  machine: MachineIR,
  contracts: Contracts,
  path: string,
  edge: EdgeIR,
  bindings: Bindings,
  effect: boolean,
) {
  // XState merges a single patch after the transition callback. Both the
  // enqueued arguments and every RHS capture the original context.
  const updates = edge.assignments?.map(
    (field) => field.name + ": " + value(field.value, field, machine, bindings),
  )
  const parts = []
  // In beta.14 an absolute transition to a parent restarts it. A targetless
  // result selects this handler (even when empty) and keeps active inputs.
  // A compound self-transition can also restart children without their input.
  if (edge.target) {
    const target = contracts.nodes.get(edge.target)
    const retain =
      !edge.reenter &&
      contracts.nodes.get(path)?.kind !== "choice" &&
      target &&
      (edge.target === path
        ? contracts.contracted.has(target)
        : target.params && path.startsWith(edge.target + "."))
    if (!retain)
      parts.push(`target: "#${machine.name}.${edge.target}"${contracts.setup ? " as const" : ""}`)
    if (edge.reenter) parts.push("reenter: true as const")
    if (edge.targetArgs)
      parts.push("input: " + contracts.input(edge.target, edge.targetArgs, bindings))
  }
  if (updates?.length)
    parts.push(
      `context: ${block(updates)}${contracts.setup ? " as const" : ""} satisfies globalThis.Partial<$${machine.name}Context>`,
    )
  const body = [
    ...actions(machine, edge.actions, effect, bindings),
    parts.length ? `return { ${parts.join(", ")} }` : "return {}",
  ].join("\n")
  return guarded(machine, edge, bindings, body)
}

function guardHelpers(machine: MachineIR) {
  const { checked } = guardUsage(machine)
  if (!checked) return ""
  const check = `function $boolean(value: unknown, source: string): boolean {
  if (typeof value !== "boolean") throw new globalThis.TypeError("Expected boolean from " + source)
  return value
}
`
  return check
}

// Check and bind the same snapshot, even if the group or a slot is a getter.
// A callback that returns false or throws never falls back to the default.
function bindGuardDefaults(machine: MachineIR) {
  if (!machine.slots.some(hasGuardDefault)) return ""
  const guards = machine.slots.filter((s) => s.kind === "guard")
  const bindings = guards.map(
    (s) =>
      `${s.name}: $guard$${s.name}` +
      (hasGuardDefault(s) ? ` = ${defaultGuardName(machine, s.name)}` : ""),
  )
  const checks = guards.map((s) => {
    const error = hasGuardDefault(s)
      ? `expects guards.${s.name} to be a function`
      : `requires guards.${s.name}`
    return `if (typeof $guard$${s.name} !== "function") throw new globalThis.TypeError("${machine.name} ${error}")`
  })
  return `  const $guards = impl.guards
  if ($guards !== undefined && ($guards === null || typeof $guards !== "object" || globalThis.Array.isArray($guards))) throw new globalThis.TypeError("${machine.name} expects a guards object")
  const { ${bindings.join(", ")} } = $guards ?? {}
  ${checks.join("\n  ")}
`
}

function guardExpression(
  machine: MachineIR,
  guard: GuardIR,
  bindings: Bindings,
  composed = false,
): string {
  // Keep each call and its arguments inside the corresponding lazy operand.
  const operand = (child: GuardIR) => guardExpression(machine, child, bindings, true)
  switch (guard.kind) {
    case "literalEq": {
      const field = value(guard.field, guard, machine, bindings, { operand: true })
      return `${comparisonOperand(field)} === ${JSON.stringify(guard.literal.value)}`
    }
    case "predicate":
      return value(guard, guard, machine, bindings)
    case "ruleset": {
      const usesEvent = machine.rulesets.find((r) => r.name === guard.name)?.eventDomain
      const argument = guard.argument ? ", " + value(guard.argument, guard, machine, bindings) : ""
      const frame = ruleCallFrame(
        !!usesEvent && guard.optionalInput !== "none",
        guard.optionalInput,
      )
      const result = `$rules${machine.name}.run_${guard.name}(${frame}${argument}).value`
      return `$boolean(${result}, "ruleset '${guard.name}'")`
    }
    case "group":
      return operand(guard.operand)
    case "not":
      return `!(${operand(guard.operand)})`
    case "and":
    case "or":
      return `(${operand(guard.left)} ${guard.kind === "and" ? "&&" : "||"} ${operand(guard.right)})`
    default: {
      const params = args(machine, guard, bindings)
      const optional = machine.slots.some((s) => s.name === guard.name && hasGuardDefault(s))
      const call = machine.slots.some(hasGuardDefault)
        ? `$guard$${guard.name}.call(${["$guards", ...params].join(", ")})`
        : `impl.guards.${guard.name}(${params.join(", ")})`
      return composed || optional ? `$boolean(${call}, "guard '${guard.name}'")` : call
    }
  }
}

function guarded(machine: MachineIR, edge: EdgeIR, bindings: Bindings, body: string) {
  const { guard } = edge
  if (!guard) return body
  const condition = guardExpression(machine, guard, bindings)
  return `if (${condition}) {\n${body}\n}`
}

function params(machine: MachineIR, scope: ReturnType<typeof stateScope>, key?: string) {
  const event =
    machine.events.find((e) => e.name === key) ??
    machine.internalEvents?.find((e) => e.name === key)
  const type = event ? eventType(event, machine) : "{ type: string }"
  return scope.params(type, !event, true) + ", enqueue: " + enqueueType(machine)
}

function block(parts: string[]): string {
  if (!parts.length) return "{}"
  return "{\n" + parts.join(",\n").replace(/^/gm, "  ") + "\n}"
}

function stateConfig(
  machine: MachineIR,
  state: StateIR,
  types: ModuleIR["types"],
  contracts: Contracts,
  aliases: ReadonlyMap<string, MachineIR>,
  effect: boolean,
  prefix = "",
  parentContext = `$${machine.name}Context`,
): string {
  const path = prefix + state.name
  const scope = stateScope(
    machine,
    state,
    parentContext,
    effect && machine.slots.some((s) => s.kind === "action"),
  )
  const render = (edge: EdgeIR, bindings: Bindings = scope.bindings) =>
    renderEdge(machine, contracts, path, edge, bindings, effect)
  if (Object.hasOwn(Object.prototype, state.name)) unsupported(state, state.name)
  const sections: string[] = []
  if (state.invokes.length)
    sections.push(
      emitInvokes(
        machine,
        state.invokes,
        types,
        aliases,
        scope,
        (edge) => {
          if (!edge.match) return render(edge)
          const body = emitMatch(machine, edge.match, types, scope.bindings, render)
          return guarded(machine, edge, scope.bindings, body)
        },
        effect,
      ),
    )
  if (state.kind === "final" || state.kind === "parallel") sections.push(`type: "${state.kind}"`)
  if (state.history) {
    const sibling = state.history.target.slice(prefix.length)
    sections.push(
      'type: "history"',
      `history: "${state.history.mode}"`,
      `target: ${JSON.stringify(sibling)}`,
    )
  }
  if (state.tags) sections.push(`tags: ${JSON.stringify(state.tags)} satisfies string[]`)
  if (state.output) {
    if (!machine.output) unsupported(state, "final output without machine output type")
    const scope = { kind: "output" as const, at: numericLocation(state.source) }
    const expr = value(state.output, state, machine, undefined, { scope })
    const result = checkedScalar(state.output, expr, scope)
    sections.push(
      `output: ({ context }: { context: $${machine.name}Context }): ${emitType(machine.output, machine, machine)} => ${result}`,
    )
  }
  if (state.initial) sections.push(contracts.initial(state, path + "."))
  if (state.children.length)
    sections.push(
      "states: " +
        block(
          state.children.map((child) =>
            stateConfig(
              machine,
              child,
              types,
              contracts,
              aliases,
              effect,
              path + ".",
              scope.context,
            ),
          ),
        ),
    )
  const payloadType = `{ type: string${eventPayload(machine)} }`
  const shadowsPrototype = [...machine.events, ...(machine.internalEvents ?? [])].some((event) =>
    event.params.some((param) => Object.hasOwn(Object.prototype, param.name)),
  )
  const normalizeEvent = shadowsPrototype
    ? `const event = $event($raw) as ${payloadType}`
    : `const event: ${payloadType} = $event($raw)`
  if (state.kind === "choice") {
    sections.push(
      'type: "choice"',
      `choice: (${scope.params("{ type: string }", true)}) => {
${emitChoice(machine, state, types, render, normalizeEvent)}
}`,
    )
  }
  if (state.onDone?.length) {
    sections.push(`onDone: (${params(machine, scope)}) => {
${normalizeEvent}
${state.onDone.map((edge) => render(edge)).join("\n")}
}`)
  }
  for (const hook of ["entry", "exit"] as const) {
    if (!state[hook].length) continue
    // Hooks can observe any incoming event, including timers without payloads.
    const body = actions(machine, state[hook], effect, scope.bindings, [...machine.types, ...types])
    sections.push(
      `${hook}: (${params(machine, scope)}) => {\n${normalizeEvent}\n${body.join("\n")}\n}`,
    )
  }
  // Calling enqueue selects a transition, so declining every branch must queue nothing.
  const on = new Map<string, TransitionIR[]>()
  const after = new Map<string, TransitionIR[]>()
  for (const edge of state.transitions) {
    if (edge.kind === "timeout") {
      sections.push(
        `timeout: ${edge.delay ? "impl.delays." + edge.delay : edge.delayMs}`,
        `onTimeout: (${params(machine, scope)}) => {
${normalizeEvent}
${render(edge)}
}`,
      )
      continue
    }
    const table = edge.kind === "after" ? after : on
    const key = edge.kind === "after" ? (edge.delay ?? String(edge.delayMs)) : edge.event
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
        if (edge.kind === "match") return emitMatch(machine, edge, types, scope.bindings, render)
        return render(edge)
      })
      return `${key}: (${params(machine, scope, trigger === "on" ? key : undefined)}) => {\n${trigger === "after" ? normalizeEvent + "\n" : ""}${body.join("\n")}\n}`
    })
    sections.push(trigger + ": " + block(handlers))
  }
  return state.name + ": " + block(sections)
}

function contextConfig(machine: MachineIR, types: ModuleIR["types"]) {
  const visibleTypes = [...machine.types, ...types]
  const bindings = machine.input ? new Map([["input", "input"]]) : undefined
  const entries = machine.context.map((field) => {
    if (field.name === "__proto__") unsupported(field, field.name)
    if (field.defaultValue) {
      return field.name + ": " + value(field.defaultValue, field, machine, bindings)
    }
    switch (emitType(field.type, field, machine)) {
      case "string":
        return field.name + ': ""'
      case "number":
        return field.name + ": 0"
      case "boolean":
        return field.name + ": false"
      default:
        if (allowsUndefined(field.type, visibleTypes)) return field.name + ": undefined"
        return unsupported(field, "missing context default for " + field.name)
    }
  })
  const params = machine.input ? `{ input }: { input: ${fields(machine.input, machine)} }` : ""
  return `context: (${params}): $${machine.name}Context => (${block(entries)}),`
}

function emitMachine(
  machine: MachineIR,
  types: ModuleIR["types"],
  contracts: Contracts,
  aliases: ReadonlyMap<string, MachineIR>,
  isChild: boolean,
  binding?: EffectBinding,
) {
  const effect = binding !== undefined
  if (machine.states.length && !machine.initial) unsupported(machine, "missing initial")
  const actions = machine.slots.filter((slot) => slot.kind === "action")
  const guards = machine.slots.filter((slot) => slot.kind === "guard")
  const delays = machine.slots.filter((slot) => slot.kind === "delay")
  const actors = actorCallbacks(machine, effect)
  const children = childBindings(aliases, machine, binding?.children)
  const sources = [...actorSources(machine, effect), ...children.sources]
  const { name } = machine
  for (const key of [
    ...machine.events,
    ...(machine.internalEvents ?? []),
    ...(machine.emitted ?? []),
    ...machine.slots,
  ]) {
    if (Object.hasOwn(Object.prototype, key.name)) unsupported(key, key.name)
  }
  // The DSL excludes $ in identifiers. Keep helper and generic names distinct
  // from user aliases even inside the configuration factory.
  const groups = []
  const constraints = binding?.constraints
  const results = constraints ? [...constraints.keys()] : actions.map((_, i) => "$R" + i)
  const generic = results.length ? "<" + results.join(", ") + ">" : ""
  const declaration = constraints?.size
    ? "<" + Array.from(constraints, ([key, bound]) => key + " extends " + bound).join(", ") + ">"
    : generic
  for (const [kind, slots] of [
    ["actions", actions],
    ["guards", guards],
  ] as const) {
    if (!slots.length) continue
    const callbacks = slots.map((slot, i) => {
      const params = slot.params.map((p, index) => `arg${index}: ${emitType(p.type, p, machine)}`)
      if (machine.context.length) params.push(`scope: ${hostScope(machine)}`)
      const result =
        slot.kind === "guard"
          ? "boolean"
          : effect
            ? `void | $Effect.Effect<void, never, $action$${slot.name}>`
            : `$R${i} & ([$R${i}] extends [void] ? void : never)`
      return `${slot.name}${hasGuardDefault(slot) ? "?" : ""}: (${params.join(", ")}) => ${result}`
    })
    groups.push(`${kind}${slots.every(hasGuardDefault) ? "?" : ""}: { ${callbacks.join("; ")} }`)
  }
  if (delays.length) {
    const scope = `{ context: globalThis.Readonly<$${name}Context>, event: { type: string } }`
    groups.push(
      `delays: { ${delays.map((delay) => delay.name + ": (scope: " + scope + ") => number").join("; ")} }`,
    )
  }
  if (actors.length) groups.push(`actors: { ${actors.join("; ")} }`)
  if (children.callbacks.length) groups.push(`children: { ${children.callbacks.join("; ")} }`)
  const defaults = bindGuardDefaults(machine)
  const checks = machine.slots
    .filter((s) => !defaults || s.kind !== "guard")
    .map((slot) => {
      const group = slot.kind + "s"
      return `if (typeof impl?.${group}?.${slot.name} !== "function") throw new globalThis.TypeError("${name} requires ${group}.${slot.name}")`
    })
  const schemas = [`context: ${schema("$" + name + "Context")}`]
  const methods = []
  for (const key of ["events", "internalEvents", "emitted"] as const) {
    const protocol = machine[key]
    if (!protocol) continue
    const entries = protocol.map(
      (event) => `${event.name}: ${schema(fields(event.params, machine))}`,
    )
    schemas.push(`${key}: { ${entries.join(", ")} }`)
    if (key !== "events")
      methods.push(
        `${key === "internalEvents" ? "raise" : "emit"}: (event: ${eventUnion(protocol, machine) || "never"}) => void`,
      )
  }
  const queue = methods.length
    ? `type ${enqueueType(machine)} = $Enqueue & { ${methods.join("; ")} }\n`
    : ""
  if (machine.input) schemas.push(`input: ${schema(fields(machine.input, machine))}`)
  if (machine.output) schemas.push(`output: ${schema(emitType(machine.output, machine, machine))}`)
  const named = effect && actions.length ? effectActions(machine, actions) : undefined
  if (named) schemas.push(named.schema)
  const setup = `const $builder = /*#__PURE__*/ $setup({${named ? "\n    " + named.sources : ""}
    ${delays.length ? "delays: impl.delays,\n    " : ""}${sources.length ? `actors: { ${sources.join(", ")} },` : ""}
    ${contracts.setup ? contracts.setup + "\n    " : ""}schemas: { ${schemas.join(", ")} },
  })`
  // A configuration with defaults also validates the supplied overrides.
  const raw = `/*#__PURE__*/ $builder.createMachine(${defaults ? "" : "/*#__PURE__*/ "}$config${name}(impl))`
  const logic = effect ? `/*#__PURE__*/ $withEffectHost(${raw})` : raw
  const result =
    isChild && effect
      ? `const logic = ${logic}
  return $register<typeof logic, [${results.join(", ")}]>(logic)`
      : `return ${isChild ? `$register(${logic})` : logic}`
  return `
${queue}${named?.type ?? ""}type $${name}Implementations${declaration} = {
  ${groups.join("\n  ")}
}

function $config${name}${declaration}(impl: $${name}Implementations${generic}) {
${defaults}${guardHelpers(machine)}  return {
    id: "${name}",
    ${contextConfig(machine, types)}
    ${machine.initial ? contracts.initial(machine) + "," : ""}
    states: {
      ${machine.states.map((state) => stateConfig(machine, state, types, contracts, aliases, effect)).join(",\n      ")}
    }
  } as const
}

export function implement${name}${effect ? "Effect" : ""}${declaration}(impl: $${name}Implementations${generic}) {
  ${checks.join("\n  ")}
  ${setup}
  ${result}
}
`
}

export function emitSource(ir: ModuleIR, options?: SourceOptions) {
  const effect = options?.services !== undefined
  if (!ir.machines.length) throw new Error("emit-pkg requires at least one machine")
  // Constructors and exported service bindings share the factory value namespace.
  const generatedNames = new Set<string>()
  for (const machine of ir.machines) {
    generatedNames.add("implement" + machine.name + (effect ? "Effect" : ""))
    if (machine.rulesets.length || machine.facts.length) generatedNames.add("rules" + machine.name)
  }
  for (const type of ir.types) {
    if (type.kind !== "type" && generatedNames.has(type.name))
      unsupported(type, "constructor conflicting with generated export " + type.name)
  }
  for (const service of ir.services ?? []) {
    if (options?.services?.has(service.name) && generatedNames.has(service.name))
      unsupported(service, "service conflicting with generated export " + service.name)
  }
  // Only factories referenced by a parent need registration, regardless of declaration order.
  const children = new Set<MachineIR>()
  const machines = ir.machines.map((machine) => {
    const contracts = stateContracts(machine, effect)
    const aliases = childAliases(contracts.nodes.values(), ir)
    for (const child of aliases.values()) children.add(child)
    return { machine, contracts, aliases }
  })
  const bindings = effect
    ? effectBindings(new Map(machines.map(({ machine, aliases }) => [machine, aliases])))
    : undefined
  const hasChildren = children.size > 0
  const asyncImport = ir.machines.some((m) => m.slots.some((slot) => slot.kind === "actor"))
    ? ", createAsyncLogic as $createAsyncLogic"
    : ""
  // Preserve never when inferring through the adapter's optional action
  // requirement marker. A tuple also keeps sibling slots independent.
  const brand = effect ? "$BoundChildLogic<R>" : "$BoundChildLogic"
  const imports = options?.services
    ? effectImports(options.services)
    : `import { setup as $setup, types as $types${asyncImport} } from "xstate"`
  return `${imports}

${options?.core ?? machineHelpers(hasChildren) + emitRules(ir, hasChildren)}${
    hasChildren
      ? `
// Keep the nominal type nameable in consumer declarations without exporting its key.
declare const $module: unique symbol
export interface $BoundChildLogic${effect ? "<R = unknown>" : ""} { readonly [$module]: ${effect ? "R" : "true"} }
const $bindings = /*#__PURE__*/ new globalThis.WeakSet<object>()

function $register<T extends object${effect ? ", R" : ""}>(logic: T): T & ${brand} {
  $bindings.add(logic)
  return logic as T & ${brand}
}

const $child = /*#__PURE__*/ $childCheck<$BoundChildLogic>($bindings)
`
      : ""
  }
${machines.map(({ machine, contracts, aliases }) => emitMachine(machine, ir.types, contracts, aliases, children.has(machine), bindings?.get(machine))).join("")}`.replace(
    /\n[ \t]+(?=\n)/g,
    "\n",
  )
}
