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

// Host code supplies trusted logic with synchronous test doubles via the generated implementation factory.
// Steps contain data only. Step 0 is startup, subsequent steps are numbered from 1.
export function simulate(
  fixture: (record: (call: string) => void) => AnyStateMachine,
  initial: Observation,
  steps: readonly SimulationStep[],
) {
  const clock = replayClock()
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
      else clock.advance(step.advanceMs)
      divergence = observe(step.expected)
    }
    return { trace, divergence }
  } finally {
    actor.stop()
  }
}

// SimulatedClock jumps to its target before dispatch. Stop at each deadline
// so timers created by a transition start at that transition's virtual time.
function replayClock() {
  const clock = new SimulatedClock()
  const timers = new Map<number, { deadline: number; run: () => void }>()
  const ready: number[] = []
  function deadline(ms: number) {
    const end = clock.now() + ms
    if (!Number.isSafeInteger(ms) || ms < 0 || !Number.isSafeInteger(end))
      throw new RangeError("Invalid clock increment")
    return end
  }
  return {
    now: () => clock.now(),
    setTimeout(run: () => void, ms: number) {
      const end = deadline(ms)
      // Dispatch outside the clock flush to avoid recursive zero-delay chains.
      const id: number = clock.setTimeout(() => ready.push(id), ms)
      timers.set(id, { deadline: end, run })
      return id
    },
    clearTimeout(id: number) {
      timers.delete(id)
      clock.clearTimeout(id)
    },
    advance(ms: number) {
      const end = deadline(ms)
      let remaining = 10000
      while (true) {
        let next = end
        for (const timer of timers.values()) next = Math.min(next, timer.deadline)
        clock.set(next)
        if (!ready.length) return
        for (const id of ready) {
          const timer = timers.get(id)
          if (!timer) continue // cancelled by an earlier callback at the same deadline
          if (--remaining < 0) throw new RangeError("Timer limit exceeded in one advance")
          timers.delete(id)
          timer.run()
        }
        ready.length = 0
      }
    },
  }
}
