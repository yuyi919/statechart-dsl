import type { StateValue } from "xstate"

/** Constraints on one settled snapshot, including startup. */
export interface HostExpectation {
  /** Exact alternatives, including the complete tree for a compound or parallel state. */
  readonly allowedTargets?: readonly StateValue[]
  /** Upper bound by name. [] forbids all observed effects. Order and counts are unrestricted. */
  readonly allowedEffects?: readonly string[]
  /** Defaults to active. Only the last observation may require done. */
  readonly status?: "active" | "done"
}

export type HostScenarioStep = HostExpectation &
  (
    | {
        readonly event: Readonly<Record<string, unknown> & { type: string }>
        readonly advanceMs?: never
      }
    | { readonly advanceMs: number; readonly event?: never }
  )

/** One data-only offline run. No values or handlers are inherited from Live bindings. */
export interface HostScenario {
  readonly input?: Readonly<Record<string, unknown>>
  readonly guards?: Readonly<Record<string, boolean>>
  readonly actors?: Readonly<Record<string, "pending">>
  readonly delays?: Readonly<Record<string, number>>
  readonly initial?: HostExpectation
  readonly steps: readonly HostScenarioStep[]
}
