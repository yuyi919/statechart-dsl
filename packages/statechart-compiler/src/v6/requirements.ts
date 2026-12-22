import type { MachineIR, ModuleIR } from "../ir/model.js"
import { unsupported } from "./types.js"

// @xstate/effect beta.6 counts invoke edges, including the final Effect
// operation. The next level silently erases R (experiments/xstate-v6/probes).
export function effectRequirements(ir: ModuleIR) {
  const machines = new Map(ir.machines.map((machine) => [machine.name, machine]))
  const requirements = new Set<string>()
  const depths = new Map<MachineIR, number>()
  function check(machine: MachineIR, prefix: number): number {
    const previous = depths.get(machine)
    if (previous !== undefined && previous + prefix <= 10) return previous
    let depth = 0
    const states = machine.states.slice()
    for (const state of states) {
      states.push(...state.children)
      for (const invoke of state.invokes) {
        if (prefix >= 10)
          unsupported(invoke, "Effect requires at most 10 invoke edges, including actor operations")
        const child = "child" in invoke ? machines.get(invoke.child) : undefined
        depth = Math.max(depth, 1 + (child ? check(child, prefix + 1) : 0))
      }
    }
    depths.set(machine, depth)
    return depth
  }
  for (const machine of ir.machines) {
    check(machine, 0)
    for (const slot of machine.slots) {
      if (slot.kind !== "actor" && slot.kind !== "action") continue
      for (const service of slot.requirements ?? []) requirements.add(service)
    }
  }
  return requirements
}
