// Input bounds stay fixed when a caller opts into a larger execution budget.
export const maxSourceLength = 131_072
export const maxStateDepth = 64
export const maxReplaySteps = 10_000
export const maxRuleAssertions = 10_000
export const maxInternalIterations = 10_000
export const defaultWork = 10_000
export const maxWork = 100_000

export interface SimulationLimit {
  readonly kind:
    | "source-length"
    | "commands"
    | "timer-callbacks"
    | "machine-steps"
    | "xstate-iterations"
    | "expression-steps"
  /** Total size for rejected input, or the first attempted count over the limit. */
  readonly used: number
  readonly max: number
}

export class SimulationLimitError extends RangeError {
  constructor(
    message: string,
    readonly limit: SimulationLimit,
    readonly step?: number,
  ) {
    super(message)
  }
}
