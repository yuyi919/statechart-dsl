import { createLiveMachineStore, type LiveMachineBundle } from "@stateclause/compiler/browser"
import { createActor, type Actor, type AnyStateMachine } from "xstate"
import { stimulusEvents, validProfile, type Evaluation, type Stimulus } from "./stimulus.js"

interface Observer {
  recordAction(call: string): void
  reset(): void
  snapshot(state: unknown, context: unknown, canCool: boolean): void
  error(version: number, error: unknown): void
}

// Own both the accepted versions and their actors. Only a validated
// candidate or an explicit rollback may retire a running actor.
export function createEmotionSession(observer: Observer, signal: AbortSignal) {
  let actor: Actor<AnyStateMachine> | undefined
  const eventDomain = ["STIMULUS"]
  const store = createLiveMachineStore({
    contract: {
      machineName: "EmotionIntakeEngine",
      input: {},
      events: {
        SET_PROFILE: { trust: "number", fatigue: "number", tone: "StimulusTone" },
        STIMULUS: { kind: "string", intensity: "number" },
        COOL_DOWN: {},
      },
      rulesets: {
        arousalDelta: { eventDomain, strategy: "sum", returnType: "number" },
        peakIntensity: { eventDomain, strategy: "max", returnType: "number" },
        tags: { eventDomain, strategy: "collect", returnType: "string[]" },
        evaluateTrigger: {
          eventDomain,
          strategy: "first",
          returnType: "EmotionTrigger",
          hasWildcard: true,
        },
      },
    },
    guards: { validProfile },
    actions: {
      recordTrigger: (reason: string) =>
        observer.recordAction(`recordTrigger(${JSON.stringify(reason)})`),
      recordPeak: (level: number) => observer.recordAction(`recordPeak(${level})`),
    },
  })

  signal.addEventListener(
    "abort",
    () => {
      actor?.stop()
      actor = undefined
    },
    { once: true },
  )

  function start(bundle: LiveMachineBundle) {
    if (signal.aborted) return
    actor?.stop()
    observer.reset()
    const next = createActor(bundle.machine)
    actor = next
    next.subscribe({
      next(snapshot) {
        if (signal.aborted || actor !== next) return
        observer.snapshot(snapshot.value, snapshot.context, snapshot.can({ type: "COOL_DOWN" }))
      },
      error(error) {
        if (signal.aborted || actor !== next) return
        observer.error(bundle.version, error)
      },
    })
    next.start()
  }

  // Keep the version and actor paired even if a view fails to render.
  async function apply(source: string) {
    const result = await store.apply(source)
    if (signal.aborted) return
    if (result.ok) {
      if (store.getCurrent() !== result.bundle) return
      start(result.bundle)
    } else if (result.errors.some((error) => error.code === "apply-superseded")) return
    return result
  }

  function rollback() {
    if (signal.aborted) return null
    const previous = store.rollback()
    if (previous) start(previous)
    return previous
  }

  function evaluate(stimulus: Stimulus): Evaluation | undefined {
    const bundle = store.getCurrent()
    if (!bundle || !actor || actor.getSnapshot().status !== "active") return
    const { profile, event } = stimulusEvents(stimulus)
    if (!actor.getSnapshot().can(profile)) return { kind: "denied" }
    actor.send(profile)
    const before = actor.getSnapshot()
    if (before.status !== "active") return
    // Show all four traces against the same pre-transition context. Only
    // the actor selects a transition and executes its host actions.
    const input = { context: before.context, event }
    const report = bundle.rules.evaluateAll(input)

    const { version } = bundle
    if (!report.ok) return { kind: "failed", version, reason: report.error }
    actor.send(event)
    const after = actor.getSnapshot()
    if (after.status === "error") return

    return {
      kind: "sent",
      version,
      report,
      input,
      tone: stimulus.tone,
      from: before.value,
      state: after.value,
      context: after.context,
    }
  }

  function cool(): { state: unknown } | undefined {
    if (!actor) return
    observer.reset()
    actor.send({ type: "COOL_DOWN" })
    return { state: actor.getSnapshot().value }
  }

  return { apply, rollback, evaluate, cool, snapshot: () => store.snapshot() }
}
