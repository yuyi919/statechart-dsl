import { createCallbackLogic } from "xstate"
import type { CallIR } from "../../../ir/model.js"
import type { Machine } from "../../../language/generated/ast.js"
import { checkSlotNames } from "../protocol.js"
import { lowerMachine } from "../lower.js"
import type { RuleObservation } from "./trace.js"
import { maxInternalIterations, SimulationLimitError, type SimulationLimit } from "./limits.js"
import type { SimulationRequest } from "./request.js"

// Only data and recorder callbacks cross this boundary. A pending actor double
// never completes, and leaving its state cancels it.
export function simulationMachine(
  machine: Machine,
  req: SimulationRequest,
  observeEffect?: (name: string, call?: CallIR) => void,
) {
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
    function effect(name: string, call?: CallIR) {
      record(name)
      observeEffect?.(name, call)
    }
    const actors = Object.fromEntries(
      Array.from(req.actors.keys(), (name) => [
        name,
        createCallbackLogic(() => {
          effect(`start:${name}`)
          return () => effect(`stop:${name}`)
        }),
      ]),
    )
    const delays = Object.fromEntries(
      Array.from(req.delays, ([name, ms]) => [
        name,
        () => {
          observeEffect?.(`delay:${name}`)
          return ms
        },
      ]),
    )
    return build({
      input: req.input,
      actors,
      delays,
      actions(call) {
        effect(call.kind ? `${call.kind}:${call.name}` : call.name, call)
      },
      guards: Object.fromEntries(
        Array.from(req.guards, ([name, allowed]) => [name, () => allowed]),
      ),
      onGuard(name, result) {
        tick()
        record(`${name}:${result}`)
      },
      onRule({ ruleset, value }) {
        rules.push({ ruleset, value })
      },
      tick,
      // The XState guard applies to a single macrostep. It also counts
      // completion events and stabilization with no selected transition.
      maxSteps: maxInternalIterations,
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
