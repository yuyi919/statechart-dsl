import {
  setup,
  type AnyActorLogic,
  type AnyEventObject,
  type AnyStateMachine,
  type ActorLogicValidator,
} from "xstate"
import type { Machine } from "../../language/generated/ast.js"
import { compileMachineIR, type ControlSources } from "../../ir/lower.js"
import type {
  CallIR,
  EdgeIR,
  InvokeBranchIR,
  MachineIR,
  StateIR,
  TransitionIR,
  ValueIR,
} from "../../ir/model.js"
import { liveBindings, type EvaluationScope } from "../rule-evaluator.js"
import { stateContracts, transitionGroups, contextDefault } from "../../v6/state.js"
import { controlExpressions, type ControlOptions, type Frame } from "./expressions.js"
import { MachineError, machineProtocol } from "./protocol.js"

export interface MachineScope {
  readonly context: Readonly<Record<string, unknown>>
  readonly event: AnyEventObject
}

export interface MachineHost extends ControlOptions {
  readonly input?: unknown
  /** Offline replay substitutes a recorder for host actions, including signals. */
  readonly actions: Readonly<Record<string, (...args: any[]) => void>> | ((call: CallIR) => void)
  readonly actors: Record<string, AnyActorLogic>
  readonly delays: Record<string, (scope: MachineScope) => number>
  readonly tick?: () => void
}

type Queue = {
  (action: (...args: unknown[]) => void, ...args: unknown[]): void
  raise(event: AnyEventObject): void
  emit(event: AnyEventObject): void
}

// Internal lookup tables have no inherited entries. Public context, inputs
// and events stay plain records like AOT. Object.fromEntries defines own
// data properties (including __proto__) without invoking a setter.
function dictionary<T>(entries: Iterable<readonly [string, T]>): Record<string, T> {
  const result: Record<string, T> = Object.create(null)
  for (const [key, item] of entries) result[key] = item
  return result
}

// Lower once, keeping AST links local to this machine. Both the live host and
// deterministic replay execute these XState callbacks, never generated JS.
export function lowerMachine(machine: Machine) {
  const sources: ControlSources = { values: new Map(), arms: new Map(), typedCalls: [] }
  const module = compileMachineIR(machine, machine.$container, sources)
  const ir = module.machines[0]!
  if (!ir.initial)
    throw new MachineError("unsupported-feature", "A runnable machine requires an initial state.")
  const contracts = stateContracts(ir)
  for (const node of [
    ...ir.slots,
    ...ir.context,
    ...ir.events,
    ...(ir.internalEvents ?? []),
    ...(ir.emitted ?? []),
    ...contracts.nodes.values(),
  ]) {
    if (Object.hasOwn(Object.prototype, node.name))
      throw new MachineError(
        "unsupported-feature",
        `Unsupported XState key '${node.name}' at line ${node.source.line}.`,
      )
  }
  const protocol = machineProtocol(ir, module.types)
  const bindings = liveBindings(machine.$container, machine, sources.typedCalls)
  const types = [...ir.types, ...module.types]
  // Check absent defaults while loading, before a version can be installed.
  const defaults = ir.context.map((field) =>
    field.defaultValue ? undefined : contextDefault(field, types, ir),
  )

  function build(host: MachineHost): AnyStateMachine {
    const { scope, value, accepts, match, hostArgs } = controlExpressions(
      machine,
      ir,
      sources,
      bindings.types,
      host,
    )
    const startup = scope({ context: {}, event: { type: "xstate.init" } })
    function context({ input = host.input }: { input?: unknown }) {
      protocol.validateInput(input)
      const view = scope({ context: {}, event: { type: "xstate.init" }, input })
      return Object.fromEntries(
        ir.context.map((f, i) => [
          f.name,
          f.defaultValue ? value(f.defaultValue, view) : defaults[i],
        ]),
      )
    }
    function input(path: string, args: ValueIR[], view: EvaluationScope) {
      const params = contracts.nodes.get(path)?.params
      if (!params || params.length !== args.length)
        throw new Error(`Invalid state input for '${path}'.`)
      return Object.fromEntries(params.map((p, i) => [p.name, value(args[i]!, view)]))
    }
    function initial(owner: MachineIR | StateIR, prefix = "") {
      if (!owner.initial) return
      return owner.initialArgs
        ? {
            target: owner.initial,
            input: input(prefix + owner.initial, owner.initialArgs, startup),
          }
        : owner.initial
    }
    function actions(calls: CallIR[], view: EvaluationScope, enqueue: Queue) {
      for (const call of calls) {
        host.tick?.()
        const args = call.args.map((a) => value(a, view))
        const binding = host.actions
        if (typeof binding === "function") enqueue(() => binding(call))
        else if (!call.kind) enqueue(binding[call.name]!, ...hostArgs(args, view))
        if (!call.kind) continue
        const declarations = call.kind === "raise" ? ir.internalEvents : ir.emitted
        const { params } = declarations!.find((e) => e.name === call.name)!
        const event = {
          type: call.name,
          ...Object.fromEntries(params.map((p, i) => [p.name, args[i]])),
        }
        enqueue[call.kind](event)
      }
    }

    function state(node: StateIR, prefix = ""): Record<string, unknown> {
      const path = prefix + node.name
      function take(edge: EdgeIR, view: EvaluationScope, enqueue?: Queue) {
        host.tick?.()
        const target = contracts.target(path, edge)
        if (enqueue) actions(edge.actions, view, enqueue)
        return {
          ...(target && { target }),
          ...(edge.reenter && { reenter: true }),
          ...(edge.targetArgs && { input: input(edge.target!, edge.targetArgs, view) }),
          ...(edge.assignments && {
            context: Object.fromEntries(
              edge.assignments.map((a) => [a.name, value(a.value, view)]),
            ),
          }),
        }
      }
      function handler(edges: (TransitionIR | EdgeIR | InvokeBranchIR)[]) {
        return (frame: Frame, enqueue: Queue) => {
          const view = scope(frame)
          for (const edge of edges) {
            if ("kind" in edge && edge.kind === "match") {
              const selected = match(edge.ruleset, edge, view, edge.factDomain)
              if (selected) return take(selected.arm, selected.view, enqueue)
            } else if (!edge.guard || accepts(edge.guard, view)) {
              if ("match" in edge && edge.match) {
                const selected = match(edge.match.selector, edge.match, view)
                if (selected) return take(selected.arm, selected.view, enqueue)
              } else return take(edge, view, enqueue)
            }
          }
        }
      }
      const config: Record<string, unknown> = Object.create(null)
      if (node.kind === "parallel" || node.kind === "final") config.type = node.kind
      if (node.tags) config.tags = node.tags
      if (node.initial) config.initial = initial(node, path + ".")
      if (node.children.length)
        config.states = dictionary(node.children.map((c) => [c.name, state(c, path + ".")]))
      if (node.history)
        Object.assign(config, {
          type: "history",
          history: node.history.mode,
          target: node.history.target.slice(prefix.length),
        })
      if (node.choice) {
        const choice = node.choice
        const triggers = choice.readsFacts ? choice.triggers : undefined
        config.type = "choice"
        config.choice = (frame: Frame) => {
          const selected = match(
            choice.selector,
            choice,
            scope(frame),
            triggers?.lifecycle ? [] : triggers?.events,
          )
          if (!selected) throw new Error(`Non-exhaustive choice: ${node.name}`)
          return take(selected.arm, selected.view)
        }
      }
      if (node.output) config.output = (frame: Frame) => value(node.output!, scope(frame))
      if (node.onDone) config.onDone = handler(node.onDone)
      for (const hook of ["entry", "exit"] as const)
        if (node[hook].length)
          config[hook] = (frame: Frame, q: Queue) => actions(node[hook], scope(frame), q)
      const { on, after, timeouts } = transitionGroups(node)
      for (const [key, table] of [
        ["on", on],
        ["after", after],
      ] as const) {
        if (table.size)
          config[key] = dictionary(Array.from(table, ([k, group]) => [k, handler(group)]))
      }
      for (const timeout of timeouts) {
        config.timeout = timeout.delay ? host.delays[timeout.delay] : timeout.delayMs
        config.onTimeout = handler([timeout])
      }
      if (node.invokes.length)
        config.invoke = node.invokes.map((invoke) => {
          if ("child" in invoke)
            throw new MachineError(
              "unsupported-feature",
              `Child invocation '${invoke.child}' needs a bound module (line ${invoke.source.line}).`,
            )
          const config: Record<string, unknown> = {
            src: invoke.actor,
            input: (frame: Frame) => {
              const view = scope(frame)
              return invoke.args.map((a) => value(a, view))
            },
          }
          for (const kind of ["onDone", "onError"] as const) {
            const branches = invoke.branches.filter((edge) => edge.kind === kind)
            if (branches.length) config[kind] = handler(branches)
          }
          return config
        })
      return config
    }
    // XState rejects an invalid public send as a dead letter. System events
    // (timers, invocation and stop) are owned by XState, as are raised events.
    const validator: ActorLogicValidator = {
      check(request) {
        if (
          request.kind !== "event" ||
          (typeof request.event?.type === "string" && request.event.type.startsWith("xstate."))
        )
          return
        try {
          protocol.validateEvent(request.event)
        } catch (error) {
          if (error instanceof Error) return error
          throw error
        }
      },
    }
    return setup({ actors: host.actors, delays: host.delays, validator }).createMachine({
      id: ir.name,
      options: { maxIterations: host.maxSteps },
      context,
      initial: initial(ir)!,
      states: dictionary(ir.states.map((s) => [s.name, state(s)])),
    })
  }
  return { ir, bindings, ...protocol, build }
}
