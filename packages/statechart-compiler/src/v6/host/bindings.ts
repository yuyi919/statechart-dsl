import { hasGuardDefault, type MachineIR } from "../../ir/model.js"
import { defaultGuardName } from "../types.js"

// Check and bind the same snapshot, even if the group or a slot is a getter.
// A callback that returns false or throws never falls back to the default.
export function bindGuardDefaults(machine: MachineIR) {
  if (!machine.slots.some(hasGuardDefault)) return ""
  const guards = machine.slots.filter((s) => s.kind === "guard")
  const bindings = guards.map(
    (s) =>
      `${s.name}: $guard$${s.name}` +
      (hasGuardDefault(s) ? ` = ${defaultGuardName(machine, s.name)}` : ""),
  )
  const checks = guards.map((s) => {
    const error = hasGuardDefault(s)
      ? `expects guards.${s.name} to be a function`
      : `requires guards.${s.name}`
    return `if (typeof $guard$${s.name} !== "function") throw new globalThis.TypeError("${machine.name} ${error}")`
  })
  return `  const $guards = impl.guards
  if ($guards !== undefined && ($guards === null || typeof $guards !== "object" || globalThis.Array.isArray($guards))) throw new globalThis.TypeError("${machine.name} expects a guards object")
  const { ${bindings.join(", ")} } = $guards ?? {}
  ${checks.join("\n  ")}
`
}

// Snapshot each method once, including accessors. Detached calls made by
// XState and calls from generated handlers share the original receiver.
export function hostCallbacks(machine: MachineIR, children: boolean) {
  if (!machine.slots.length) return { parameter: "impl", binding: "" }
  const lines: string[] = []
  const groups: string[] = []
  for (const kind of ["action", "guard", "delay", "actor"] as const) {
    const members = machine.slots.filter((s) => s.kind === kind)
    if (!members.length) continue
    const group = kind + "s"
    const receiver = "$" + group
    lines.push(`const ${receiver} = $host?.${group}`)
    if (members.some(hasGuardDefault)) {
      // bindGuardDefaults handles this group in the configuration factory.
      groups.push(
        members.every(hasGuardDefault)
          ? "...($guards !== undefined && { guards: $guards })"
          : "guards: $guards",
      )
      continue
    }
    const entries = members.map((slot) => {
      const fn = `$${kind}$${slot.name}`
      lines.push(
        `const ${fn} = ${receiver}?.${slot.name}`,
        `if (typeof ${fn} !== "function") throw new globalThis.TypeError("${machine.name} requires ${group}.${slot.name}")`,
      )
      return `${slot.name}: ${fn}.bind(${receiver})`
    })
    groups.push(`${group}: { ${entries.join(", ")} }`)
  }
  if (children) groups.push("children: $host.children")
  lines.push(`const impl = { ${groups.join(", ")} }`)
  return { parameter: "$host", binding: lines.join("\n  ") }
}
