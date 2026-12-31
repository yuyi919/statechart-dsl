import { MachineError, selectMachine } from "../runtime/machine-protocol.js"
import { parseAndValidateDocument } from "../runtime/agent-tools.js"
import { sourceDiagnostics, type SourceDiagnostics } from "../runtime/diagnostics.js"
import type { LiveDiagnostic } from "../runtime/live-types.js"
import { RuleStepLimitError } from "../runtime/rule-evaluator.js"
import {
  simulate,
  SimulationLimit,
  type Observation,
  type SimulationCommand,
  type SimulationStep,
} from "./simulate.js"
import { readSimulation, SimulationError } from "./simulation-input.js"
import { simulationMachine } from "./simulation-machine.js"

interface ReplayOptions {
  readonly machine?: string
  readonly input?: Readonly<Record<string, unknown>>
  readonly guards?: Readonly<Record<string, boolean>>
  readonly actors?: Readonly<Record<string, "pending">>
  readonly delays?: Readonly<Record<string, number>>
  readonly maxSteps?: number
  readonly traceRules?: boolean
}

export interface SimulationOptions extends ReplayOptions {
  readonly steps: readonly SimulationCommand[]
}

export interface TestOptions extends ReplayOptions {
  readonly initial: Observation
  readonly steps: readonly SimulationStep[]
}

export interface SimulationDivergence {
  readonly step: number
  readonly expected: Observation
  readonly actual: Observation
}

export interface SimulationFailure {
  readonly code:
    | SimulationError["code"]
    | "invalid-source"
    | "assertion-failed"
    | "simulation-failed"
  readonly message: string
  readonly step?: number
}

type Request<T> = T & { readonly source: string }

export type SimulationSourceReport<Replay = Request<SimulationOptions | TestOptions>> =
  SourceDiagnostics & {
    readonly trace: readonly Observation[]
    readonly replay?: Replay
  } & (
      | { readonly ok: true; readonly error?: never; readonly divergence?: never }
      | {
          readonly ok: false
          readonly error: SimulationFailure
          readonly divergence?: SimulationDivergence
        }
    )

export function simulateStatechartSource(
  source: string,
  options?: SimulationOptions,
): Promise<SimulationSourceReport<Request<SimulationOptions>>>
export function simulateStatechartSource(
  request: Request<SimulationOptions>,
): Promise<SimulationSourceReport<Request<SimulationOptions>>>
export function simulateStatechartSource(
  source: string | Request<SimulationOptions>,
  options: SimulationOptions = { steps: [] },
) {
  return runSimulation(typeof source === "string" ? { ...options, source } : { ...source }, false)
}

export function testStatechartSource(
  source: string,
  options: TestOptions,
): Promise<SimulationSourceReport<Request<TestOptions>>>
export function testStatechartSource(
  request: Request<TestOptions>,
): Promise<SimulationSourceReport<Request<TestOptions>>>
export function testStatechartSource(source: string | Request<TestOptions>, options?: TestOptions) {
  return runSimulation(typeof source === "string" ? { ...options, source } : { ...source }, true)
}

export async function runSimulation<Args extends Record<string, unknown>>(
  args: Args,
  check: boolean,
): Promise<SimulationSourceReport<Args>> {
  const trace: Observation[] = []
  let machineName: string | null = null
  let diagnostics: readonly LiveDiagnostic[] = []
  let running = false
  let replay: Args | undefined
  const snapshot = () => ({
    ...sourceDiagnostics(machineName, diagnostics),
    trace,
    ...(replay && { replay }),
  })
  try {
    const request = readSimulation(args, check)
    // Preserve the JSON representation of in-process undefined assertions.
    replay = check ? { ...args, initial: request.initial, steps: request.steps } : args
    const parsed = await parseAndValidateDocument(request.source)
    diagnostics = parsed.diagnostics
    machineName = parsed.model?.machines[0]?.name ?? null
    if (parsed.hasErrors || !parsed.model)
      return {
        ...snapshot(),
        ok: false,
        error: { code: "invalid-source", message: "Fix the source diagnostics before simulation." },
      }
    const machine = selectMachine(parsed.model, request.machine)
    machineName = machine.name
    const { fixture, validateEvent, takeRules } = simulationMachine(machine, request)
    running = true
    const { divergence } = simulate(fixture, request.initial, request.steps, {
      trace,
      validateEvent,
      traceRules: request.traceRules,
      takeRules,
      maxTimers: request.maxSteps,
    })
    if (divergence)
      return {
        ...snapshot(),
        ok: false,
        divergence,
        error: {
          code: "assertion-failed",
          message: `Trace differs at step ${divergence.step}.`,
          step: divergence.step,
        },
      }
    return { ...snapshot(), ok: true }
  } catch (error) {
    const code =
      error instanceof SimulationError || error instanceof MachineError
        ? error.code
        : error instanceof SimulationLimit || error instanceof RuleStepLimitError
          ? "step-limit"
          : "simulation-failed"
    const step =
      (error instanceof SimulationError ? error.step : undefined) ??
      (running ? trace.length : undefined)
    return {
      ...snapshot(),
      ok: false,
      error: {
        code,
        message: error instanceof Error ? error.message : String(error),
        ...(step !== undefined && { step }),
      },
    }
  }
}
