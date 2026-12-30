import { createCallbackLogic, setup, type AnyEventObject } from "xstate"
import type { Machine } from "../language/generated/ast.js"
import { compileMachineIR, type ControlSources } from "../ir/lower.js"
import type { CallIR, EdgeIR, MachineIR, StateIR, TransitionIR, ValueIR } from "../ir/model.js"
import { inputShapes } from "../ir/error-guards.js"
import { $payloadReader } from "../runtime/rule-payload.js"
import type { EvaluationScope } from "../runtime/rule-evaluator.js"
import { stateContracts, transitionGroups, contextDefault } from "../v6/state.js"
import { controlExpressions, type Frame } from "./control-expressions.js"
import { SimulationLimit } from "./simulate.js"
import { maxWork, SimulationError, type SimulationRequest } from "./simulation-input.js"

type Queue = {
  (action: () => void): void
  raise(event: AnyEventObject): void
  emit(event: AnyEventObject): void
}

// Check the actual machine protocol. Internal, emitted and lifecycle events
// never become public inputs just because the actor can handle them.
function protocol(ir: MachineIR, shared: MachineIR["types"], req: SimulationRequest) {
  const fields = (ir.input ?? []).map((p) => ({ ...p, optional: false }))
  const shapes = inputShapes(shared, {
    ...ir,
    parameters: [{ name: "input", type: { kind: "record", fields } }],
  })
  const extra = Object.keys(req.input).find((key) => !fields.some((f) => f.name === key))
  if (extra !== undefined)
    throw new SimulationError("invalid-input", `Unknown machine input '${extra}'.`)
  try {
    $payloadReader(shapes, undefined, null).capture("arg.input", req.input, "input", null, [])
  } catch (e) {
    throw new SimulationError("invalid-input", e instanceof Error ? e.message : String(e))
  }
  const names = ir.events.map((e) => e.name)
  return (event: AnyEventObject) => {
    if (!names.includes(event.type))
      throw new SimulationError(
        "invalid-event",
        `Expected a public event of '${ir.name}', got '${event.type}'.`,
      )
    try {
      $payloadReader(shapes, event, event.type).readEvent(null, names)
    } catch (e) {
      throw new SimulationError("invalid-event", e instanceof Error ? e.message : String(e))
    }
  }
}

function checkBindings(ir: MachineIR, req: SimulationRequest) {
  for (const kind of ["guard", "actor", "delay"] as const) {
    const group = `${kind}s` as const
    const declared = ir.slots.filter((s) => s.kind === kind)
    for (const key of req[group].keys())
      if (!declared.some((s) => s.name === key))
        throw new SimulationError("invalid-arguments", `Unknown ${group}.${key}.`)
    for (const slot of declared)
      if (!req[group].has(slot.name) && !(slot.kind === "guard" && slot.defaultBody))
        throw new SimulationError(
          "missing-binding",
          `Provide an offline value for ${group}.${slot.name}.`,
        )
  }
}

// Lower validated control flow into trusted XState callbacks. Never compile
// source strings into JS functions, import generated modules or call host code.
export function simulationMachine(machine: Machine, req: SimulationRequest) {
  const sources: ControlSources = { values: new Map(), arms: new Map(), hooks: [] }
  const module = compileMachineIR(machine, machine.$container, sources)
  const ir = module.machines[0]!
  if (!ir.initial)
    throw new SimulationError("unsupported-feature", "Simulation requires an initial state.")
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
      throw new SimulationError(
        "unsupported-feature",
        `Unsupported XState key '${node.name}' at line ${node.source.line}.`,
      )
  }
  checkBindings(ir, req)
  const validateEvent = protocol(ir, module.types, req)

  function fixture(record: (name: string) => void) {
    let remaining = maxWork
    function tick() {
      if (--remaining < 0) throw new SimulationLimit("Machine work limit exceeded.")
    }
    const { scope, value, accepts, match } = controlExpressions(
      machine,
      ir,
      sources,
      req,
      (name) => {
        // A denied host guard still produces a trace entry without taking an edge.
        tick()
        record(name)
      },
    )
    const startup = scope({ context: {}, event: { type: "xstate.init" }, input: req.input })
    const types = [...ir.types, ...module.types]
    const context = Object.fromEntries(
      ir.context.map((f) => [
        f.name,
        f.defaultValue ? value(f.defaultValue, startup) : contextDefault(f, types, ir),
      ]),
    )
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
        tick()
        const args = call.args.map((a) => value(a, view))
        if (!call.kind) {
          enqueue(() => record(call.name))
          continue
        }
        const declarations = call.kind === "raise" ? ir.internalEvents : ir.emitted
        const { params } = declarations!.find((e) => e.name === call.name)!
        const event = {
          type: call.name,
          ...Object.fromEntries(params.map((p, i) => [p.name, args[i]])),
        }
        enqueue(() => record(`${call.kind}:${call.name}`))
        enqueue[call.kind](event)
      }
    }

    function state(node: StateIR, prefix = ""): Record<string, unknown> {
      const path = prefix + node.name
      function take(edge: EdgeIR, view: EvaluationScope, enqueue?: Queue) {
        tick()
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
      function handler(edges: (TransitionIR | EdgeIR)[]) {
        return (frame: Frame, enqueue: Queue) => {
          const view = scope(frame)
          for (const edge of edges) {
            if ("kind" in edge && edge.kind === "match") {
              const selected = match(edge.ruleset, edge, view, edge.factDomain)
              if (selected) return take(selected.arm, selected.view, enqueue)
            } else if (!edge.guard || accepts(edge.guard, view)) return take(edge, view, enqueue)
          }
        }
      }
      const config: Record<string, unknown> = {}
      if (node.kind === "parallel" || node.kind === "final") config.type = node.kind
      if (node.tags) config.tags = node.tags
      if (node.initial) config.initial = initial(node, path + ".")
      if (node.children.length)
        config.states = Object.fromEntries(node.children.map((c) => [c.name, state(c, path + ".")]))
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
          config[key] = Object.fromEntries(Array.from(table, ([k, group]) => [k, handler(group)]))
      }
      for (const timeout of timeouts) {
        config.timeout = timeout.delay ? req.delays.get(timeout.delay) : timeout.delayMs
        config.onTimeout = handler([timeout])
      }
      if (node.invokes.length)
        config.invoke = node.invokes.map((invoke) => {
          if ("child" in invoke)
            throw new SimulationError(
              "unsupported-feature",
              `Child invocation '${invoke.child}' needs a bound module (line ${invoke.source.line}).`,
            )
          // A pending stub never completes. Leaving the state cancels it.
          return {
            src: invoke.actor,
            input: (frame: Frame) => invoke.args.map((a) => value(a, scope(frame))),
          }
        })
      return config
    }
    const actors = Object.fromEntries(
      Array.from(req.actors.keys(), (name) => [
        name,
        createCallbackLogic(() => {
          record(`start:${name}`)
          return () => record(`stop:${name}`)
        }),
      ]),
    )
    const delays = Object.fromEntries(Array.from(req.delays, ([name, ms]) => [name, () => ms]))
    return setup({ actors, delays }).createMachine({
      id: ir.name,
      context: () => context,
      initial: initial(ir)!,
      states: Object.fromEntries(ir.states.map((s) => [s.name, state(s)])),
    })
  }
  return { fixture, validateEvent }
}
