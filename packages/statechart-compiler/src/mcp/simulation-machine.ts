import { createCallbackLogic } from "xstate"
import type { Machine } from "../language/generated/ast.js"
import { checkSlotNames } from "../runtime/machine-protocol.js"
import { lowerMachine } from "../runtime/machine-core.js"
import { SimulationLimit, type RuleObservation } from "./simulate.js"
import { maxWork, type SimulationRequest } from "./simulation-input.js"

// Only data and recorder callbacks cross this boundary. A pending actor double
// never completes, and leaving its state cancels it.
export function simulationMachine(machine: Machine, req: SimulationRequest) {
  const { ir, build, validateInput, validateEvent } = lowerMachine(machine)
  for (const kind of ["guard", "actor", "delay"] as const)
    checkSlotNames(ir, kind, req[`${kind}s`].keys())
  validateInput(req.input)
  const rules: RuleObservation[] = []
  function fixture(record: (name: string) => void) {
    let remaining = maxWork
    function tick() {
      if (--remaining < 0) throw new SimulationLimit("Machine work limit exceeded.")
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
      maxSteps: maxWork,
      budget: { count: 0, maxSteps: maxWork },
    })
  }
  return { fixture, validateEvent, takeRules: () => rules.splice(0) }
}
