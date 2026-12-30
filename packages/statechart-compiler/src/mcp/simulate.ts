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

export type ReplayStep = ({ readonly event: AnyEventObject } | { readonly advanceMs: number }) & {
  readonly expected?: Observation
}

export type SimulationStep = ReplayStep & { readonly expected: Observation }

export class SimulationLimit extends RangeError {}

// Only trusted logic is accepted here. The caller binds data-only test doubles.
// Steps contain data only. Step 0 is startup, subsequent steps are numbered from 1.
export function simulate(
  fixture: (record: (call: string) => void) => AnyStateMachine,
  initial: Observation | undefined,
  steps: readonly ReplayStep[],
  options: {
    trace?: Observation[]
    maxTimers?: number
    validateEvent?: (event: AnyEventObject) => void
  } = {},
) {
  const clock = replayClock(options.maxTimers)
  const calls: string[] = []
  const actor = createActor(
    fixture((call) => {
      calls.push(call)
    }),
    { clock },
  )
  const trace: Observation[] = options.trace ?? []
  const observe = (expected?: Observation) => {
    const snapshot = actor.getSnapshot()
    if (snapshot.status === "error") throw snapshot.error
    const actual: Observation = { state: snapshot.value, calls: calls.splice(0) }
    const step = trace.length
    trace.push(actual)
    if (expected && !isDeepStrictEqual(expected, actual)) return { step, expected, actual }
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
      if ("event" in step) {
        options.validateEvent?.(step.event)
        actor.send(step.event)
      } else clock.advance(step.advanceMs)
      divergence = observe(step.expected)
    }
    return { trace, divergence }
  } finally {
    actor.stop()
  }
}

// SimulatedClock jumps to its target before dispatch. Stop at each deadline
// so timers created by a transition start at that transition's virtual time.
function replayClock(maxTimers = Infinity) {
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
          if (--remaining < 0 || --maxTimers < 0) throw new SimulationLimit("Timer limit exceeded")
          timers.delete(id)
          timer.run()
        }
        ready.length = 0
      }
    },
  }
}
