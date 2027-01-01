import { isRuleStrategy } from "../../language/generated/ast.js"
import { isHostCapability } from "./capabilities.js"
import type { HostContract } from "./host.js"

/** A contract that can be checked without running any offline scenarios. */
export type StaticHostContract = HostContract & { readonly scenarios?: never }

// Decode untyped JSON at the boundary. Type expressions and all comparisons
// belong to checkHostContract, including invalid signature diagnostics.
type Check = (value: unknown, path: string) => string | undefined

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function scalar(test: (value: unknown) => boolean, expected: string): Check {
  return (value, path) => (test(value) ? undefined : `Expected ${expected} at ${path}.`)
}

function nullable(check: Check): Check {
  return (value, path) => (value === null ? undefined : check(value, path))
}

function list(check: Check): Check {
  return (value, path) => {
    if (!Array.isArray(value)) return `Expected an array at ${path}.`
    for (const [index, item] of value.entries()) {
      const error = check(item, `${path}[${index}]`)
      if (error) return error
    }
  }
}

function dictionary(check: Check): Check {
  return (value, path) => {
    if (!isRecord(value)) return `Expected an object at ${path}.`
    for (const [name, item] of Object.entries(value)) {
      const error = check(item, `${path}.${name}`)
      if (error) return error
    }
  }
}

function shape(fields: Record<string, Check>, required: string[] = []): Check {
  return (value, path) => {
    if (!isRecord(value)) return `Expected an object at ${path}.`
    for (const key of required) if (!Object.hasOwn(value, key)) return `Missing ${path}.${key}.`
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(fields, key)) return `Unknown field ${path}.${key}.`
      const error = fields[key]!(item, `${path}.${key}`)
      if (error) return error
    }
  }
}

const text = scalar((value) => typeof value === "string", "a string")
const flag = scalar((value) => typeof value === "boolean", "a boolean")
const strings = list(text)
const fields = dictionary(text)

function slots(kind: string, extra: Record<string, Check> = {}): Check {
  return dictionary(
    shape({
      name: text,
      kind: scalar((value) => value === kind, `'${kind}'`),
      input: list(shape({ name: text, type: text }, ["name", "type"])),
      success: text,
      ...extra,
    }),
  )
}

const check = shape({
  machineName: text,
  initial: nullable(text),
  scenarios: (_value, path) =>
    `Offline scenarios at ${path} are unsupported in static checks. Pass them to validateStatechartSource instead.`,
  allowedCapabilities: list(scalar(isHostCapability, "a host capability")),
  services: strings,
  actions: slots("action", { requirements: strings }),
  guards: slots("guard", { optional: flag }),
  actors: slots("actor", { requirements: strings, returnType: text, failure: text }),
  delays: slots("delay"),
  input: fields,
  events: dictionary(fields),
  rulesets: dictionary(
    shape(
      {
        returnType: text,
        strategy: scalar(isRuleStrategy, "a rule strategy"),
        eventDomain: nullable(strings),
        optionalEvent: flag,
        parameterType: nullable(text),
        hasWildcard: flag,
      },
      ["returnType"],
    ),
  ),
  exact: flag,
} satisfies Record<keyof HostContract, Check>)

export function readStaticHostContract(value: unknown, path: string): StaticHostContract | string {
  return check(value, path) ?? (value as StaticHostContract)
}
