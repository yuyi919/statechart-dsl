import { createCallbackLogic } from "xstate"
import type { Machine } from "../../../language/generated/ast.js"
import { checkSlotNames } from "../protocol.js"
import { lowerMachine } from "../lower.js"
import type { RuleObservation } from "./trace.js"
import { defaultWork, SimulationLimitError, type SimulationLimit } from "./limits.js"
import type { SimulationRequest } from "./request.js"

// Only data and recorder callbacks cross this boundary. A pending actor double
// never completes, and leaving its state cancels it.
export function simulationMachine(machine: Machine, req: SimulationRequest) {
  const { ir, build, validateInput, validateEvent } = lowerMachine(machine)
  for (const kind of ["guard", "actor", "delay"] as const)
    checkSlotNames(ir, kind, req[`${kind}s`].keys())
  validateInput(req.input)
  const rules: RuleObservation[] = []
  // Retain the first failure outside XState. Even a recovery transition must
  // not turn exhausted work into a successful observation or a new allowance.
  let exhausted: SimulationLimitError | undefined
  function stop(message: string, limit: SimulationLimit): never {
    exhausted ??= new SimulationLimitError(message, limit)
    throw exhausted
  }
  function checkWork() {
    if (exhausted) throw exhausted
  }
  function fixture(record: (name: string) => void) {
    let work = 0
    function tick() {
      checkWork()
      if (++work > req.maxMachineSteps)
        stop("Machine work limit exceeded.", {
          kind: "machine-steps",
          used: work,
          max: req.maxMachineSteps,
        })
    }
    const actors = Object.fromEntries(
      Array.from(req.actors.keys(), (name) => [
        name,
        createCallbackLogic(() => {
          record(`start:${name}`)
          return () => record(`stop:${name}`)
        }),
      ]),
    )
    const delays = Object.fromEntries(Array.from(req.delays, ([name, ms]) => [name, () => ms]))
    return build({
      input: req.input,
      actors,
      delays,
      actions: Object.fromEntries(
        ir.slots.filter((s) => s.kind === "action").map(({ name }) => [name, () => record(name)]),
      ),
      guards: Object.fromEntries(
        Array.from(req.guards, ([name, allowed]) => [name, () => allowed]),
      ),
      onGuard(name, result) {
        tick()
        record(`${name}:${result}`)
      },
      onSignal: record,
      onRule({ ruleset, value }) {
        rules.push({ ruleset, value })
      },
      tick,
      // XState counts internal iterations, including timer delivery and
      // stabilization. Keep its existing guard even for a one-transition budget.
      maxSteps: Math.max(defaultWork, req.maxMachineSteps),
      budget: {
        count: 0,
        maxSteps: req.maxExpressionSteps,
        onLimit(used, error) {
          return stop(error.message, { kind: "expression-steps", used, max: error.maxSteps })
        },
      },
    })
  }
  return { fixture, validateEvent, checkWork, takeRules: () => rules.splice(0) }
}
