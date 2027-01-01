import { InfiniteTransitionError } from "xstate"
import { MachineError } from "../protocol.js"
import { SimulationLimitError, type SimulationLimit } from "./limits.js"

export class SimulationError extends Error {
  constructor(
    readonly code:
      | "invalid-arguments"
      | "invalid-input"
      | "invalid-event"
      | "machine-required"
      | "unknown-machine"
      | "unsupported-feature"
      | "missing-binding",
    message: string,
    readonly step?: number,
  ) {
    super(message)
  }
}

export interface SimulationFailure {
  readonly code:
    | SimulationError["code"]
    | "step-limit"
    | "invalid-source"
    | "assertion-failed"
    | "simulation-failed"
  readonly message: string
  readonly step?: number
  /** Present for step-limit failures. */
  readonly limit?: SimulationLimit
}

// One failure classification for public replay and offline admission.
export function simulationFailure(error: unknown, fallbackStep?: number): SimulationFailure {
  const limit: SimulationLimit | undefined =
    error instanceof SimulationLimitError
      ? error.limit
      : error instanceof InfiniteTransitionError
        ? { kind: "xstate-iterations", used: error.maxIterations + 1, max: error.maxIterations }
        : undefined
  const code =
    error instanceof SimulationError || error instanceof MachineError
      ? error.code
      : limit
        ? "step-limit"
        : "simulation-failed"
  const step =
    (error instanceof SimulationError || error instanceof SimulationLimitError
      ? error.step
      : undefined) ?? fallbackStep
  return {
    code,
    message: error instanceof Error ? error.message : String(error),
    ...(step !== undefined && { step }),
    ...(limit && { limit }),
  }
}
