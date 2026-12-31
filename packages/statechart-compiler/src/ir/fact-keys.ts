import { covers } from "../language/event-domains.js"
import type { MachineIR } from "./model.js"

export function factKeys(machine: MachineIR, domain?: readonly string[], optional = false) {
  return machine.facts
    .filter(
      (f) => !f.eventDomain || (!!f.optionalEvent === optional && covers(f.eventDomain, domain)),
    )
    .map((f) => f.name)
}
