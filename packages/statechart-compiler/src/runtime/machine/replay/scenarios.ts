import { AstUtils } from "langium"
import type { AnyMachineSnapshot } from "xstate"
import { isActionCall, type Machine } from "../../../language/generated/ast.js"
import { sourceError } from "../../contracts/host.js"
import type { HostExpectation, HostScenario } from "../../contracts/scenario.js"
import { isRecord } from "../../eval-input.js"
import type { LiveDiagnostic } from "../../live-types.js"
import { simulationFailure } from "./failure.js"
import { simulationMachine } from "./fixture.js"
import { maxReplaySteps } from "./limits.js"
import { exact, invalid, readSimulation, stateValue } from "./request.js"
import { equalData, simulate } from "./trace.js"

const constraints = ["allowedTargets", "allowedEffects", "status"]

function checkExpectation(value: HostExpectation, step: number) {
  if (!isRecord(value)) invalid("Expected a protocol observation.", step)
  const { allowedTargets, allowedEffects, status } = value
  if (status !== undefined && status !== "active" && status !== "done")
    invalid("Expected status 'active' or 'done'.", step)
  if (
    allowedTargets !== undefined &&
    (!Array.isArray(allowedTargets) ||
      !allowedTargets.length ||
      !allowedTargets.every((target) => stateValue(target, step)))
  )
    invalid("Expected a non-empty array of allowedTargets.", step)
  if (
    allowedEffects !== undefined &&
    (!Array.isArray(allowedEffects) ||
      !allowedEffects.every((name) => typeof name === "string" && name))
  )
    invalid("Expected an array of allowedEffects names.", step)
}

// Let the replay reader own event decoding, binding checks and budgets.
// Reject misspelled constraints rather than silently replaying without them.
function readScenario(source: string, scenario: HostScenario) {
  if (!isRecord(scenario) || !Array.isArray(scenario.steps))
    invalid("Expected a scenario with a steps array.")
  exact(scenario, ["input", "guards", "actors", "delays", "initial", "steps"], "scenario")
  const { initial = {}, steps, ...bindings } = scenario
  checkExpectation(initial, 0)
  exact(initial, constraints, "initial", 0)
  if (steps.length > maxReplaySteps)
    invalid(`Too many steps (limit ${maxReplaySteps}).`, maxReplaySteps + 1)
  const commands = steps.map((item, i) => {
    checkExpectation(item, i + 1)
    return Object.fromEntries(Object.entries(item).filter(([key]) => !constraints.includes(key)))
  })
  return readSimulation({ source, ...bindings, steps: commands }, false)
}

type Effect = { name: string; offset?: number }

export function checkScenarios(
  source: string,
  machine: Machine,
  scenarios: readonly HostScenario[],
) {
  const errors: LiveDiagnostic[] = []
  if (!Array.isArray(scenarios) || !scenarios.length)
    return [
      sourceError(
        machine,
        "host-protocol-unchecked",
        "Expected a non-empty scenarios array.",
        "name",
      ),
    ]

  const inspect = inspectMachine(machine)
  for (const [index, scenario] of scenarios.entries()) {
    let step = 0
    const path = (n: number) =>
      `scenarios[${index}].${n ? `steps[${n - 1}]` : "initial"} (step ${n})`
    const effects: Effect[] = []
    try {
      const request = readScenario(source, scenario)
      const { fixture, validateEvent, checkWork, takeRules } = simulationMachine(
        machine,
        request,
        (name, call) => effects.push({ name, ...(call && { offset: call.source.start }) }),
      )

      function accept(n: number, snapshot: AnyMachineSnapshot) {
        const expected: HostExpectation = n ? scenario.steps[n - 1]! : (scenario.initial ?? {})
        const command = request.steps[n - 1]
        const label = command
          ? "event" in command
            ? command.event.type
            : `advanceMs=${command.advanceMs}`
          : "startup"
        const location = `${path(n)} ${label}`
        const problems = inspect(location, expected, snapshot, effects, n === request.steps.length)
        errors.push(...problems)
        effects.length = 0
        step = n + 1
        return problems.length === 0
      }

      simulate(fixture, undefined, request.steps, {
        validateEvent,
        checkWork,
        takeRules,
        accept,
        maxTimers: request.maxSteps,
        onTimer: (name) => effects.push({ name }),
      })
    } catch (error) {
      const failure = simulationFailure(error, step)
      errors.push(
        sourceError(
          machine,
          "host-protocol-unchecked",
          `${path(failure.step ?? step)} could not be checked (${failure.limit?.kind ?? failure.code}). ${failure.message}`,
          "name",
        ),
      )
    }
  }
  return errors
}

// Resolve effects by the actual queued call's IR source, even if the same
// action is declared once and used on several different transitions.
function inspectMachine(machine: Machine) {
  const calls = new Map(
    AstUtils.streamAllContents(machine)
      .filter(isActionCall)
      .map((call) => [call.$cstNode?.offset, call] as const),
  )
  return (
    location: string,
    expected: HostExpectation,
    { value: state, status, error }: AnyMachineSnapshot,
    effects: readonly Effect[],
    last: boolean,
  ): LiveDiagnostic[] => {
    const errors: LiveDiagnostic[] = []
    const root = typeof state === "string" ? state : state && Object.keys(state)[0]
    const owner = machine.states.find((s) => s.name === root) ?? machine
    const { allowedTargets, allowedEffects, status: required = "active" } = expected
    if (status === "error") {
      // A previous deadline in this same advance may already have written.
      // Retain those effects, but never match targets against a stale value.
      const failure = simulationFailure(error)
      if (failure.limit) throw error
      errors.push(
        sourceError(
          machine,
          "host-protocol-status",
          `${location} ended in error. ${failure.message}`,
          "name",
        ),
      )
    } else if (status !== required || (status === "done" && !last)) {
      const reason =
        status === required ? "The scenario has further steps." : `Expected ${required}.`
      errors.push(
        sourceError(
          owner,
          "host-protocol-status",
          `${location} reached ${JSON.stringify(state)} with status ${status}. ${reason}`,
          "name",
        ),
      )
    }
    if (
      status !== "error" &&
      allowedTargets &&
      !allowedTargets.some((target) => equalData(target, state))
    )
      errors.push(
        sourceError(
          owner,
          "host-protocol-target",
          `${location} expected one of ${JSON.stringify(allowedTargets)}, found ${JSON.stringify(state)}.`,
          "name",
        ),
      )
    if (allowedEffects) {
      const permitted = new Set(allowedEffects)
      for (const { name, offset } of effects) {
        if (permitted.has(name)) continue
        const call = offset === undefined ? undefined : calls.get(offset)
        errors.push(
          sourceError(
            call ?? owner,
            "host-protocol-effect",
            `${location} produced unexpected effect '${name}'.`,
            call ? "action" : "name",
          ),
        )
      }
    }
    return errors
  }
}
