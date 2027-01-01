import {
  createActor,
  SimulatedClock,
  type AnyStateMachine,
  type AnyMachineSnapshot,
  type StateValue,
  type AnyEventObject,
} from "xstate"
import { maxReplaySteps, SimulationLimitError } from "./limits.js"

export interface RuleObservation {
  readonly ruleset: string
  readonly value: unknown
  /** JSON Pointers to null placeholders for DSL undefined values. */
  readonly undefinedPaths?: readonly string[]
}

// JSON omits undefined fields and turns undefined array items into null.
// Keep the distinction outside the value so no user payload is a sentinel.
export function ruleObservation({
  ruleset,
  value,
  undefinedPaths,
}: RuleObservation): RuleObservation {
  const marked = new Set(undefinedPaths)
  const missing: string[] = []
  function encode(item: unknown, path: string): unknown {
    if (item === undefined || (item === null && marked.delete(path))) {
      missing.push(path)
      return null
    }
    if (Array.isArray(item)) return item.map((v, i) => encode(v, path + "/" + i))
    if (item !== null && typeof item === "object")
      return Object.fromEntries(
        Object.entries(item).map(([key, v]) => [
          key,
          encode(v, path + "/" + key.replaceAll("~", "~0").replaceAll("/", "~1")),
        ]),
      )
    return item
  }
  const encoded = encode(value, "")
  if (marked.size)
    throw new TypeError("Each undefinedPaths entry must point to a null placeholder.")
  return { ruleset, value: encoded, ...(missing.length && { undefinedPaths: missing.sort() }) }
}

export interface Observation {
  readonly state: StateValue
  readonly calls: readonly string[]
  /** Evaluate nothing extra. Preserve repeated decisions and their execution order. */
  readonly rules?: readonly RuleObservation[]
}

export type SimulationCommand =
  | { readonly event: AnyEventObject; readonly advanceMs?: never }
  | { readonly advanceMs: number; readonly event?: never }

export type ReplayStep = SimulationCommand & {
  readonly expected?: Observation
}

export type SimulationStep = ReplayStep & { readonly expected: Observation }

// Observations are JSON data. Compare record keys independently of insertion
// order, including across realms. Ordered arrays remain significant.
export function equalData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) => Object.hasOwn(b, key) && equalData(Reflect.get(a, key), Reflect.get(b, key)),
    )
  )
}

// Only trusted logic is accepted here. The caller binds data-only test doubles.
// Steps contain data only. Step 0 is startup, subsequent steps are numbered from 1.
export function simulate(
  fixture: (record: (call: string) => void) => AnyStateMachine,
  initial: Observation | undefined,
  steps: readonly ReplayStep[],
  options: {
    trace?: Observation[]
    maxTimers?: number
    checkWork?: () => void
    validateEvent?: (event: AnyEventObject) => void
    traceRules?: boolean
    takeRules?: () => RuleObservation[]
    /** Admission only. Stop before the next command if this observation fails. */
    accept?: (step: number, snapshot: AnyMachineSnapshot) => boolean
    onTimer?: (effect: string) => void
  } = {},
) {
  const clock = replayClock(options.maxTimers, options.checkWork, options.onTimer)
  let accepted = true
  const calls: string[] = []
  const actor = createActor(
    fixture((call) => {
      calls.push(call)
    }),
    { clock },
  )
  const trace: Observation[] = options.trace ?? []
  const observe = (expected?: Observation) => {
    options.checkWork?.()
    const snapshot = actor.getSnapshot()
    if (options.accept && !options.accept(trace.length, snapshot)) {
      accepted = false
      return
    }
    if (snapshot.status === "error") throw snapshot.error
    const decisions = options.takeRules?.() ?? []
    const rules = options.traceRules || expected?.rules ? decisions.map(ruleObservation) : undefined
    const actual: Observation = {
      state: snapshot.value,
      calls: calls.splice(0),
      ...(rules && { rules }),
    }
    const step = trace.length
    trace.push(actual)
    if (
      expected &&
      (!equalData(expected.state, actual.state) ||
        !equalData(expected.calls, actual.calls) ||
        (expected.rules && !equalData(expected.rules, rules)))
    )
      return { step, expected, actual }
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
      if (divergence || !accepted) break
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
function replayClock(
  maxTimers = maxReplaySteps,
  checkWork?: () => void,
  onTimer?: (effect: string) => void,
) {
  if (!Number.isSafeInteger(maxTimers) || maxTimers < 0)
    throw new RangeError("maxTimers must be a non-negative safe integer.")
  let callbacks = 0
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
      onTimer?.("timer:schedule")
      return id
    },
    clearTimeout(id: number) {
      if (timers.delete(id)) onTimer?.("timer:cancel")
      clock.clearTimeout(id)
    },
    advance(ms: number) {
      const end = deadline(ms)
      while (true) {
        let next = end
        for (const timer of timers.values()) next = Math.min(next, timer.deadline)
        clock.set(next)
        if (!ready.length) return
        for (const id of ready) {
          const timer = timers.get(id)
          if (!timer) continue // cancelled by an earlier callback at the same deadline
          if (++callbacks > maxTimers)
            throw new SimulationLimitError("Timer limit exceeded", {
              kind: "timer-callbacks",
              used: callbacks,
              max: maxTimers,
            })
          timers.delete(id)
          timer.run()
          checkWork?.()
        }
        ready.length = 0
      }
    },
  }
}
