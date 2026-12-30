import { parseAndValidateDocument } from "../runtime/agent-tools.js"
import type { LiveDiagnostic } from "../runtime/live-types.js"
import { RuleStepLimitError } from "../runtime/rule-evaluator.js"
import { simulate, SimulationLimit, type Observation } from "./simulate.js"
import { readSimulation, SimulationError } from "./simulation-input.js"
import { simulationMachine } from "./simulation-machine.js"

export async function runSimulation(args: Record<string, unknown>, check: boolean) {
  const trace: Observation[] = []
  let machineName: string | null = null
  let diagnostics: readonly LiveDiagnostic[] = []
  let running = false
  let replay: Record<string, unknown> | undefined
  const snapshot = () => ({ machineName, diagnostics, trace, ...(replay && { replay }) })
  try {
    const request = readSimulation(args, check)
    replay = args
    const parsed = await parseAndValidateDocument(request.source)
    diagnostics = parsed.diagnostics
    if (parsed.hasErrors || !parsed.model)
      return {
        ...snapshot(),
        ok: false,
        error: { code: "invalid-source", message: "Fix the source diagnostics before simulation." },
      }
    const machines = parsed.model.machines
    if (!request.machine && machines.length !== 1)
      throw new SimulationError(
        "machine-required",
        machines.length ? "Choose a machine by name." : "Simulation requires a machine.",
      )
    const machine = request.machine ? machines.find((m) => m.name === request.machine) : machines[0]
    if (!machine)
      throw new SimulationError("unknown-machine", `No machine named '${request.machine}'.`)
    machineName = machine.name
    const { fixture, validateEvent } = simulationMachine(machine, request)
    running = true
    const { divergence } = simulate(fixture, request.initial, request.steps, {
      trace,
      validateEvent,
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
      error instanceof SimulationError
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
