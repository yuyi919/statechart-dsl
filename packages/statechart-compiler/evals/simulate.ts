import { isDeepStrictEqual } from "node:util"
import {
  createActor,
  SimulatedClock,
  type AnyStateMachine,
  type StateValue,
  type AnyEventObject,
} from "xstate"

export interface Observation {
  readonly state: StateValue
  readonly calls: readonly string[]
}

export type SimulationStep = (
  | { readonly event: AnyEventObject }
  | { readonly advanceMs: number }
) & { readonly expected: Observation }

// Host code supplies trusted logic with synchronous test doubles via machine.provide.
// Steps contain data only. Step 0 is startup, subsequent steps are numbered from 1.
export function simulate(
  fixture: (record: (call: string) => void) => AnyStateMachine,
  initial: Observation,
  steps: readonly SimulationStep[],
) {
  const clock = new SimulatedClock()
  const calls: string[] = []
  const actor = createActor(
    fixture((call) => {
      calls.push(call)
    }),
    { clock },
  )
  const trace: Observation[] = []
  const observe = (expected: Observation) => {
    const snapshot = actor.getSnapshot()
    if (snapshot.status === "error") throw snapshot.error
    const actual: Observation = { state: snapshot.value, calls: calls.splice(0) }
    const step = trace.length
    trace.push(actual)
    if (!isDeepStrictEqual(expected, actual)) return { step, expected, actual }
  }
  actor.subscribe({
    error: () => {
      /* observe surfaces the actor error synchronously */
    },
  })
  try {
    actor.start()
    let divergence = observe(initial)
    for (const step of steps) {
      if (divergence) break
      if ("event" in step) actor.send(step.event)
      else {
        if (!Number.isSafeInteger(step.advanceMs) || step.advanceMs < 0)
          throw new RangeError("Invalid clock increment")
        clock.increment(step.advanceMs)
      }
      divergence = observe(step.expected)
    }
    return { trace, divergence }
  } finally {
    actor.stop()
  }
}
