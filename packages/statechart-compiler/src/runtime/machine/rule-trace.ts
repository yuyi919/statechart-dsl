import type {
  ActorRefLike,
  AnyActorScope,
  AnyEventObject,
  AnyMachineSnapshot,
  AnyStateMachine,
} from "xstate"
import type { LiveRuleEvaluation } from "../live-types.js"
import type { ControlOptions } from "./expressions.js"

type Outcome =
  | {
      readonly outcome: "computed" | "committed" | "unhandled"
      readonly snapshot: AnyMachineSnapshot
    }
  | { readonly outcome: "error"; readonly error: unknown; readonly failedRuleset?: string }

/** One initial or event macrostep. Rules include rejected guards and successful
 * evaluations before an error. No individual rule implies a state change. */
export type LiveRuleTrace = Outcome & {
  readonly machineName: string
  readonly version: number
  /** null for initialTransition and transition, even from an actor snapshot. */
  readonly actorRef: ActorRefLike | null
  readonly event: Readonly<AnyEventObject>
  readonly rules: readonly LiveRuleEvaluation[]
}

type Attempt = { rules: LiveRuleEvaluation[]; pending?: string }
type Result = ReturnType<AnyStateMachine["transition"]>

export function observeRules(
  machineName: string,
  version: number,
  observe: (trace: LiveRuleTrace) => void,
) {
  // XState gives can/check their own self. Even a probe nested in an active
  // guard on the very same snapshot and event has no entry in this map.
  const active = new WeakMap<object, Attempt>()
  const hooks: Pick<ControlOptions, "onRuleStart" | "onRule"> = {
    onRuleStart(name, frame) {
      const step = frame.self && active.get(frame.self)
      if (step) step.pending = name
    },
    onRule(result, frame) {
      const step = frame.self && active.get(frame.self)
      if (!step) return
      Object.freeze(result.facts)
      step.rules.push(result)
      delete step.pending
    },
  }

  function run(
    scope: AnyActorScope,
    event: AnyEventObject,
    previous: unknown,
    calculate: () => Result,
  ): Result {
    // Also preserve XState's direct, scope-less machine method calls.
    if (!scope) return calculate()
    const self = scope.self
    const parent = active.get(self)
    const step: Attempt = { rules: [] }
    // In XState v6 beta.14 an Actor supplies its own scope. Pure calls supply
    // a separate inert scope, including when planning from an actor snapshot.
    const actorRef = Object.is(scope, self) ? self : null
    function publish(outcome: Outcome) {
      const trace = Object.freeze({
        machineName,
        version,
        actorRef,
        event,
        rules: Object.freeze(step.rules),
        ...outcome,
      })
      try {
        const result: unknown = observe(trace)
        if (result) void Promise.resolve(result).catch(() => {})
      } catch {
        // An observer cannot replace a transition result or its exception.
      }
    }
    function failure(error: unknown) {
      publish({ outcome: "error", error, ...(step.pending && { failedRuleset: step.pending }) })
    }
    if (actorRef) {
      // XState calculates first, then runs effects and publishes a snapshot.
      // This includes entry effects delayed until actor.start(). A passive
      // listener never consumes an otherwise unhandled actor error.
      const subscription = actorRef.subscribe({
        passive: true,
        next(snapshot) {
          subscription.unsubscribe()
          publish({ outcome: snapshot === previous ? "unhandled" : "committed", snapshot })
        },
        error: failure,
      })
    }
    let result: Result
    active.set(self, step)
    try {
      result = calculate()
    } catch (error) {
      if (!actorRef) failure(error)
      throw error
    } finally {
      if (parent) active.set(self, parent)
      else active.delete(self)
    }
    const [next] = result
    if (!actorRef && next.status !== "stopped") {
      if (next !== previous && next.status === "error") failure(next.error)
      else publish({ outcome: next === previous ? "unhandled" : "computed", snapshot: next })
    }
    return result
  }

  // Install only on this newly built, still private machine. Keep XState's
  // machine identity, its real snapshot methods and its original effects.
  function attach(machine: AnyStateMachine) {
    const initialTransition = machine.initialTransition.bind(machine)
    const transition = machine.transition.bind(machine)
    machine.initialTransition = (input, scope) =>
      run(scope, { type: "xstate.init" }, undefined, () => initialTransition(input, scope))
    machine.transition = (snapshot, event, scope) =>
      run(scope, event, snapshot, () => transition(snapshot, event, scope))
  }
  return { hooks, attach }
}
