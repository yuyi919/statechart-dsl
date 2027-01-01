import { inputShapes } from "../../ir/error-guards.js"
import { hasGuardDefault, type MachineIR, type SlotIR } from "../../ir/model.js"
import type { Machine, Model } from "../../language/generated/ast.js"
import { isRecord } from "../eval-input.js"
import { $payloadReader } from "../rule-payload.js"

export class MachineError extends Error {
  constructor(
    readonly code:
      | "invalid-input"
      | "invalid-event"
      | "unsupported-feature"
      | "missing-binding"
      | "invalid-arguments"
      | "machine-required"
      | "unknown-machine",
    message: string,
  ) {
    super(message)
  }
}

export function selectMachine(model: Model, name?: string): Machine {
  if (name === undefined && model.machines.length !== 1)
    throw new MachineError(
      "machine-required",
      model.machines.length ? "Choose a machine by name." : "A machine declaration is required.",
    )
  const machine =
    name === undefined ? model.machines[0] : model.machines.find((m) => m.name === name)
  if (!machine) throw new MachineError("unknown-machine", `No machine named '${name}'.`)
  return machine
}

// Only public events cross the host boundary. XState delivers raised and
// lifecycle events internally, independently of this protocol.
export function machineProtocol(ir: MachineIR, shared: MachineIR["types"]) {
  const fields = (ir.input ?? []).map((p) => ({ ...p, optional: false }))
  const shapes = inputShapes(shared, {
    ...ir,
    parameters: [{ name: "input", type: { kind: "record", fields } }],
  })
  const names = ir.events.map((e) => e.name)
  function validateInput(input: unknown = {}) {
    if (!isRecord(input))
      throw new MachineError("invalid-input", "Expected an object of machine input fields.")
    const extra = Object.keys(input).find((key) => !fields.some((f) => f.name === key))
    if (extra !== undefined)
      throw new MachineError("invalid-input", `Unknown machine input '${extra}'.`)
    try {
      // Validate without replacing nested values. A rule can compare a
      // context field initialized from input with an event by reference.
      $payloadReader(shapes, undefined, null).capture("arg.input", input, "input", null, [])
    } catch (error) {
      throw new MachineError(
        "invalid-input",
        error instanceof Error ? error.message : String(error),
      )
    }
  }
  function validateEvent(event: unknown) {
    try {
      const tag = isRecord(event) && Object.hasOwn(event, "type") ? event.type : undefined
      if (!isRecord(event) || typeof tag !== "string" || !names.includes(tag))
        throw new TypeError(
          `Expected a public event of '${ir.name}', got '${typeof tag === "string" ? tag : "unknown"}'.`,
        )
      $payloadReader(shapes, event, tag).readEvent(null, names)
    } catch (error) {
      throw new MachineError(
        "invalid-event",
        error instanceof Error ? error.message : String(error),
      )
    }
  }
  return { validateInput, validateEvent }
}

export function checkSlotNames(ir: MachineIR, kind: SlotIR["kind"], names: Iterable<string>) {
  const declared = ir.slots.filter((slot) => slot.kind === kind)
  const provided = new Set(names)
  for (const name of provided)
    if (!declared.some((slot) => slot.name === name))
      throw new MachineError("invalid-arguments", `Unknown ${kind}s.${name}.`)
  for (const slot of declared)
    if (!hasGuardDefault(slot) && !provided.has(slot.name))
      throw new MachineError("missing-binding", `${ir.name} requires ${kind}s.${slot.name}.`)
}

// Accept class methods for declared slots, never arbitrary inherited keys from
// a dictionary or Object.prototype. Avoid executing getters during discovery.
function hasInstanceMethod(host: object, name: string) {
  if (Object.hasOwn(host, name)) return false
  for (
    let proto = Object.getPrototypeOf(host);
    proto && proto !== Object.prototype;
    proto = Object.getPrototypeOf(proto)
  ) {
    const ctor = Object.getOwnPropertyDescriptor(proto, "constructor")?.value
    if (typeof ctor !== "function" || ctor.prototype !== proto) return false
    const method = Object.getOwnPropertyDescriptor(proto, name)
    if (method) return !method.enumerable && (typeof method.value === "function" || !!method.get)
  }
  return false
}

export function hostFunctions<T>(
  ir: MachineIR,
  kind: SlotIR["kind"],
  bindings?: Readonly<Record<string, T>>,
): Record<string, T> {
  if (bindings !== undefined && !isRecord(bindings))
    throw new MachineError("invalid-arguments", `${ir.name} expects a ${kind}s object.`)
  const callbacks: Record<string, T> = Object.create(null)
  const slots = ir.slots.filter((slot) => slot.kind === kind)
  const names = new Set<string>()
  if (bindings) {
    for (const key of Object.keys(bindings)) {
      // A stateful host may keep data alongside its callbacks. Unknown
      // methods still fail the slot-name check, including misspellings.
      const field = Object.getOwnPropertyDescriptor(bindings, key)
      if (
        field &&
        "value" in field &&
        typeof field.value !== "function" &&
        !slots.some((s) => s.name === key)
      )
        continue
      names.add(key)
    }
    for (const { name } of slots) if (hasInstanceMethod(bindings, name)) names.add(name)
  }
  checkSlotNames(ir, kind, names)
  for (const slot of slots) {
    const fn = names.has(slot.name) ? bindings?.[slot.name] : undefined
    if (fn === undefined && hasGuardDefault(slot)) continue
    if (typeof fn !== "function")
      throw new MachineError(
        "invalid-arguments",
        `${ir.name} expects ${kind}s.${slot.name} to be a function.`,
      )
    callbacks[slot.name] = fn.bind(bindings)
  }
  return callbacks
}
