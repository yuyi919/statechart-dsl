import type { StateValue } from "xstate"
import { isRecord } from "../runtime/eval-input.js"
import type { Observation, ReplayStep } from "./simulate.js"

export const maxWork = 10_000
const maxSourceLength = 131_072
const maxStateDepth = 64

const time = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }
const observation = {
  type: "object",
  additionalProperties: false,
  required: ["state", "calls"],
  properties: {
    state: {
      description: `A state name or a state tree with at most ${maxStateDepth} object levels.`,
      oneOf: [
        { type: "string", minLength: 1 },
        { type: "object", minProperties: 1 },
      ],
    },
    calls: {
      type: "array",
      items: { type: "string" },
      description: "Ordered calls since the previous snapshot.",
    },
  },
}

export function simulationTool(check: boolean) {
  const expected = check ? ["expected"] : []
  const properties = {
    source: {
      type: "string",
      maxLength: maxSourceLength,
      description: "Self-contained .sc source.",
    },
    machine: {
      type: "string",
      minLength: 1,
      description: "Machine name. Required for multi-machine documents.",
    },
    input: {
      type: "object",
      description: "Declared startup input fields, not a context override or rule arguments.",
    },
    guards: {
      type: "object",
      additionalProperties: { type: "boolean" },
      description: "Constant host guard overrides.",
    },
    delays: {
      type: "object",
      additionalProperties: time,
      description: "Named delays in milliseconds.",
    },
    actors: {
      type: "object",
      additionalProperties: { const: "pending" },
      description: "Explicit pending, cancellable offline actor doubles.",
    },
    maxSteps: {
      type: "integer",
      minimum: 1,
      maximum: maxWork,
      default: maxWork,
      description: "Maximum input steps and maximum total timer callbacks, counted separately.",
    },
    ...(check && { initial: observation }),
    steps: {
      type: "array",
      maxItems: maxWork,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          event: {
            type: "object",
            properties: { type: { type: "string", minLength: 1 } },
            required: ["type"],
          },
          advanceMs: time,
          ...(check && { expected: observation }),
        },
        oneOf: [{ required: ["event", ...expected] }, { required: ["advanceMs", ...expected] }],
      },
    },
  }
  return {
    name: check ? "test_sc" : "simulate_sc",
    description: check
      ? "Check a deterministic StateClause trace. Supply initial and each step's expected {state, calls} from simulate_sc. Stops at the first difference (startup is step 0). No host code or I/O."
      : "Replay StateClause public events or virtual time offline. Returns startup and per-step {state, calls} plus replay input. Actions are recorded by name. Supply data-only guard, delay or pending actor doubles.",
    inputSchema: {
      type: "object",
      properties,
      additionalProperties: false,
      required: check ? ["source", "initial", "steps"] : ["source", "steps"],
    },
  }
}

export class SimulationError extends Error {
  constructor(
    readonly code:
      | "invalid-arguments"
      | "invalid-input"
      | "invalid-event"
      | "step-limit"
      | "machine-required"
      | "unknown-machine"
      | "unsupported-feature"
      | "missing-binding",
    message: string,
    readonly step?: number,
  ) {
    super(message)
  }
}

function invalid(message: string, step?: number): never {
  throw new SimulationError("invalid-arguments", message, step)
}

function exact(record: Record<string, unknown>, keys: string[], label: string, step?: number) {
  const key = Object.keys(record).find((k) => !keys.includes(k))
  if (key !== undefined) invalid(`Unexpected field '${key}' in ${label}.`, step)
}

function stateValue(value: unknown, step: number, depth = 0): value is StateValue {
  if (depth > maxStateDepth) invalid(`Expected state exceeds ${maxStateDepth} levels.`, step)
  if (typeof value === "string") return value.length > 0
  return (
    isRecord(value) &&
    Object.keys(value).length > 0 &&
    Object.values(value).every((child) => stateValue(child, step, depth + 1))
  )
}

function readObservation(value: unknown, step: number): Observation {
  if (
    !isRecord(value) ||
    !stateValue(value.state, step) ||
    !Array.isArray(value.calls) ||
    !value.calls.every((s: unknown) => typeof s === "string")
  )
    invalid("Expected {state, calls: string[]} for startup and every asserted step.", step)
  exact(value, ["state", "calls"], "observation", step)
  return { state: value.state, calls: value.calls }
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

function bindings<T>(name: string, raw: unknown, valid: (value: unknown) => value is T) {
  const result = new Map<string, T>()
  if (raw !== undefined) {
    if (!isRecord(raw)) invalid(`'${name}' must be an object.`)
    for (const [key, value] of Object.entries(raw)) {
      if (!valid(value)) invalid(`Invalid offline binding for ${name}.${key}.`)
      result.set(key, value)
    }
  }
  return result
}

export function readSimulation(raw: Record<string, unknown>, check: boolean) {
  exact(raw, Object.keys(simulationTool(check).inputSchema.properties), "tool arguments")
  const { source, machine, input = {}, initial, steps, maxSteps = maxWork } = raw
  if (typeof source !== "string" || !Array.isArray(steps))
    invalid("Provide source (string) and steps (array).")
  if (source.length > maxSourceLength)
    throw new SimulationError("step-limit", `Source exceeds ${maxSourceLength} characters.`)
  if (machine !== undefined && (typeof machine !== "string" || !machine.trim()))
    invalid("'machine' must be a non-empty name.")
  if (!isRecord(input)) invalid("'input' must be an object of machine input fields.")
  if (!isTime(maxSteps) || maxSteps === 0 || maxSteps > maxWork)
    invalid(`Use an integer maxSteps from 1 to ${maxWork}.`)
  if (steps.length > maxSteps)
    throw new SimulationError("step-limit", `Too many steps (limit ${maxSteps}).`, maxSteps + 1)
  let elapsed = 0
  const commands = steps.map((item: unknown, i): ReplayStep => {
    const step = i + 1
    if (!isRecord(item) || Object.hasOwn(item, "event") === Object.hasOwn(item, "advanceMs"))
      invalid("Use exactly one of event or advanceMs in each step.", step)
    exact(item, check ? ["event", "advanceMs", "expected"] : ["event", "advanceMs"], "step", step)
    const assertion = check ? { expected: readObservation(item.expected, step) } : {}
    if (Object.hasOwn(item, "event")) {
      const event = item.event
      if (!isRecord(event) || typeof event.type !== "string" || !event.type)
        throw new SimulationError(
          "invalid-event",
          "Provide an event object with a public type.",
          step,
        )
      return { event: { ...event, type: event.type }, ...assertion }
    }
    if (!isTime(item.advanceMs) || !Number.isSafeInteger(elapsed + item.advanceMs))
      invalid("advanceMs and total virtual time must be non-negative safe integers.", step)
    elapsed += item.advanceMs
    return { advanceMs: item.advanceMs, ...assertion }
  })
  return {
    source,
    machine,
    input,
    maxSteps,
    initial: check ? readObservation(initial, 0) : undefined,
    steps: commands,
    guards: bindings("guards", raw.guards, (value) => typeof value === "boolean"),
    delays: bindings("delays", raw.delays, isTime),
    actors: bindings("actors", raw.actors, (value) => value === "pending"),
  }
}
export type SimulationRequest = ReturnType<typeof readSimulation>
