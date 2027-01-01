import type { StateValue } from "xstate"
import {
  defaultWork,
  maxInternalIterations,
  maxReplaySteps,
  maxRuleAssertions,
  maxSourceLength,
  maxStateDepth,
  maxWork,
  SimulationLimitError,
} from "./limits.js"
import { isRecord } from "../../eval-input.js"
import {
  ruleObservation,
  type Observation,
  type ReplayStep,
  type RuleObservation,
} from "./trace.js"

const time = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }
const workBudget = { type: "integer", minimum: 1, maximum: maxWork, default: defaultWork }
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
    rules: {
      type: "array",
      maxItems: maxRuleAssertions,
      description:
        "Optional ordered results actually used by guards, match and choice during this step.",
      items: {
        type: "object",
        required: ["ruleset", "value"],
        additionalProperties: false,
        properties: {
          ruleset: { type: "string", minLength: 1 },
          value: {},
          undefinedPaths: {
            description: "JSON Pointers to null placeholders for undefined, relative to value.",
            type: "array",
            items: { type: "string" },
            minItems: 1,
            uniqueItems: true,
          },
        },
      },
    },
    calls: {
      type: "array",
      items: { type: "string" },
      description: "Ordered calls since the previous snapshot.",
    },
  },
}

export function simulationSchema(check: boolean) {
  const expected = check ? ["expected"] : []
  const properties = {
    source: {
      type: "string",
      maxLength: maxSourceLength,
      description: `Self-contained .sc source, up to ${maxSourceLength} UTF-16 code units.`,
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
    traceRules: {
      type: "boolean",
      description: "Include the ordered ruleset decisions in each observation.",
    },
    maxSteps: {
      type: "integer",
      minimum: 1,
      maximum: maxReplaySteps,
      default: maxReplaySteps,
      description: "Maximum input steps and maximum total timer callbacks, counted separately.",
    },
    maxMachineSteps: {
      ...workBudget,
      description: `Cumulative work for transitions, actions and host guards across this replay. XState separately caps each macrostep at ${maxInternalIterations} internal iterations.`,
    },
    maxExpressionSteps: {
      ...workBudget,
      description:
        "Cumulative expression evaluation steps, including facts, patterns and rule arms.",
    },
    ...(check && { initial: observation }),
    steps: {
      type: "array",
      maxItems: maxReplaySteps,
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
    type: "object",
    properties,
    additionalProperties: false,
    required: check ? ["source", "initial", "steps"] : ["source", "steps"],
  }
}

export class SimulationError extends Error {
  constructor(
    readonly code:
      | "invalid-arguments"
      | "invalid-input"
      | "invalid-event"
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
  exact(value, ["state", "calls", "rules"], "observation", step)
  const snapshot = { state: value.state, calls: value.calls }
  if (!Object.hasOwn(value, "rules")) return snapshot
  if (!Array.isArray(value.rules) || value.rules.length > maxRuleAssertions)
    invalid("Expected rules to be an array of ruleset decisions.", step)
  const rules = value.rules.map((item: unknown): RuleObservation => {
    if (
      !isRecord(item) ||
      typeof item.ruleset !== "string" ||
      !item.ruleset ||
      !Object.hasOwn(item, "value")
    )
      invalid("Expected a {ruleset, value} decision.", step)
    exact(item, ["ruleset", "value", "undefinedPaths"], "ruleset decision", step)
    const { ruleset, value, undefinedPaths } = item
    if (
      undefinedPaths !== undefined &&
      (!Array.isArray(undefinedPaths) ||
        !undefinedPaths.length ||
        new Set(undefinedPaths).size !== undefinedPaths.length ||
        !undefinedPaths.every((p: unknown) => typeof p === "string"))
    )
      invalid("Expected a non-empty array of distinct JSON Pointers in undefinedPaths.", step)
    try {
      return ruleObservation({ ruleset, value, ...(undefinedPaths && { undefinedPaths }) })
    } catch (error) {
      invalid(error instanceof Error ? error.message : String(error), step)
    }
  })
  return { ...snapshot, rules }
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

// Check the tag on the original event. Spreading first would lose
// non-enumerable tags, and re-reading a getter may change the decision.
function readEvent(value: unknown, step: number) {
  if (isRecord(value) && Object.hasOwn(value, "type")) {
    try {
      const { type, ...payload } = value
      if (typeof type === "string" && type) return { type, ...payload }
    } catch {
      throw new SimulationError("invalid-event", "Cannot read event fields.", step)
    }
  }
  throw new SimulationError("invalid-event", "Provide an event object with a public type.", step)
}

export function readSimulation(raw: Record<string, unknown>, check: boolean) {
  const { properties } = simulationSchema(check)
  exact(raw, Object.keys(properties), "tool arguments")
  const { source, machine, input = {}, initial, steps, traceRules = false } = raw
  if (typeof traceRules !== "boolean") invalid("'traceRules' must be a boolean.")
  if (typeof source !== "string" || !Array.isArray(steps))
    invalid("Provide source (string) and steps (array).")
  if (source.length > maxSourceLength)
    throw new SimulationLimitError(`Source exceeds ${maxSourceLength} UTF-16 code units.`, {
      kind: "source-length",
      used: source.length,
      max: maxSourceLength,
    })
  if (machine !== undefined && (typeof machine !== "string" || !machine.trim()))
    invalid("'machine' must be a non-empty name.")
  if (!isRecord(input)) invalid("'input' must be an object of machine input fields.")
  function readBudget(name: "maxSteps" | "maxMachineSteps" | "maxExpressionSteps") {
    const { minimum, maximum, default: fallback } = properties[name]
    const value = raw[name]
    if (value === undefined) return fallback
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < minimum ||
      value > maximum
    )
      invalid(`Use an integer ${name} from ${minimum} to ${maximum}.`)
    return value
  }
  const maxSteps = readBudget("maxSteps")
  const maxMachineSteps = readBudget("maxMachineSteps")
  const maxExpressionSteps = readBudget("maxExpressionSteps")
  if (steps.length > maxSteps)
    throw new SimulationLimitError(
      `Too many steps (limit ${maxSteps}).`,
      { kind: "commands", used: steps.length, max: maxSteps },
      maxSteps + 1,
    )
  let elapsed = 0
  const commands = steps.map((item: unknown, i): ReplayStep => {
    const step = i + 1
    if (!isRecord(item) || Object.hasOwn(item, "event") === Object.hasOwn(item, "advanceMs"))
      invalid("Use exactly one of event or advanceMs in each step.", step)
    exact(item, check ? ["event", "advanceMs", "expected"] : ["event", "advanceMs"], "step", step)
    const assertion = check ? { expected: readObservation(item.expected, step) } : {}
    if (Object.hasOwn(item, "event")) {
      return { event: readEvent(item.event, step), ...assertion }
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
    maxMachineSteps,
    maxExpressionSteps,
    traceRules,
    initial: check ? readObservation(initial, 0) : undefined,
    steps: commands,
    guards: bindings("guards", raw.guards, (value) => typeof value === "boolean"),
    delays: bindings("delays", raw.delays, isTime),
    actors: bindings("actors", raw.actors, (value) => value === "pending"),
  }
}
export type SimulationRequest = ReturnType<typeof readSimulation>
