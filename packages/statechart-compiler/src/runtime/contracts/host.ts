import type { AstNode, LangiumParser } from "langium"
import {
  isEventsSection,
  isInputSection,
  type Model,
  type Param,
  type TypeExpr,
} from "../../language/generated/ast.js"
import { rulesetReturnType } from "../../language/ruleset-result.js"
import { signatureMatcher } from "./signature.js"
import { outlineRuleset } from "./outline.js"
import type { LiveDiagnostic, RuleStrategyKind } from "../live-types.js"

type Fields = Readonly<Record<string, string>>

/** Opting in requires exactly one machine in the independently validated document.
 * Types use StateClause signatures, preserving names and ignoring union and field order. */
export interface HostContract {
  readonly machineName?: string
  readonly input?: Fields
  readonly events?: Readonly<Record<string, Fields>>
  readonly rulesets?: Readonly<
    Record<
      string,
      {
        readonly returnType: string
        readonly strategy?: RuleStrategyKind
        readonly eventDomain?: readonly string[] | null
        readonly optionalEvent?: boolean
        readonly parameterType?: string | null
        /** When true, require exactly one '_' arm in the final position. */
        readonly hasWildcard?: boolean
      }
    >
  >
  /** Reject additional public events and/or rulesets in the specified groups. */
  readonly exact?: boolean
}

export interface SourceOptions {
  readonly contract?: HostContract
}

export function sourceError(
  node: AstNode | undefined,
  code: string,
  message: string,
): LiveDiagnostic {
  const range = node?.$cstNode?.range
  return Object.freeze({
    severity: "error",
    code,
    message,
    line: (range?.start.line ?? 0) + 1,
    column: (range?.start.character ?? 0) + 1,
    endLine: (range?.end.line ?? 0) + 1,
    endColumn: (range?.end.character ?? 0) + 1,
  })
}

function sameDomain(actual: readonly string[] | undefined, expected: readonly string[] | null) {
  if (expected === null) return actual === undefined
  if (actual?.length !== expected.length) return false
  const names = new Set(expected)
  return names.size === expected.length && actual.every((name) => names.has(name))
}

export function checkHostContract(
  model: Model,
  contract: HostContract,
  parser: LangiumParser,
): LiveDiagnostic[] {
  const [machine, extra] = model.machines
  if (!machine || extra)
    return [
      sourceError(
        extra,
        "host-machine-count",
        `Expected exactly one self-contained machine, found ${model.machines.length}.`,
      ),
    ]

  const errors: LiveDiagnostic[] = []
  const compare = signatureMatcher(parser)
  function matches(owner: AstNode, path: string, actual: TypeExpr | undefined, text: string) {
    const result = compare(actual, text)
    if (result.error)
      errors.push(
        sourceError(owner, "host-signature", `Invalid type signature at ${path}. ${result.error}`),
      )
    return result.matches
  }

  // Check every host signature even when another field is missing or invalid.
  // Keep the group diagnostics for consumers that handle them by code.
  function fieldsMatch(owner: AstNode, path: string, actual: readonly Param[], expected: Fields) {
    const fields = new Map(actual.map((field) => [field.name, field]))
    let valid = actual.length === Object.keys(expected).length
    for (const [name, text] of Object.entries(expected)) {
      const field = fields.get(name)
      if (!matches(field ?? owner, `${path}.${name}`, field?.type, text)) valid = false
    }
    return valid
  }

  if (contract.machineName !== undefined && machine.name !== contract.machineName)
    errors.push(
      sourceError(
        machine,
        "host-machine-name",
        `Expected machine '${contract.machineName}', found '${machine.name}'.`,
      ),
    )
  const input = machine.sections.find(isInputSection)
  if (
    contract.input &&
    !fieldsMatch(input ?? machine, "input", input?.fields ?? [], contract.input)
  )
    errors.push(
      sourceError(
        input ?? machine,
        "host-input",
        `Expected machine input ${JSON.stringify(contract.input)}.`,
      ),
    )

  const events = machine.sections.filter(isEventsSection).flatMap((section) => section.events)
  for (const [name, fields] of Object.entries(contract.events ?? {})) {
    const event = events.find((e) => e.name === name)
    if (!fieldsMatch(event ?? machine, `events.${name}`, event?.params ?? [], fields) || !event)
      errors.push(
        sourceError(
          event ?? machine,
          "host-event",
          `Expected public event '${name}' with payload ${JSON.stringify(fields)}.`,
        ),
      )
  }

  for (const [name, expected] of Object.entries(contract.rulesets ?? {})) {
    const rule = machine.rulesets.find((r) => r.name === name)
    const returns = matches(
      rule ?? machine,
      `rulesets.${name}.returnType`,
      rule && rulesetReturnType(rule),
      expected.returnType,
    )
    const parameter =
      expected.parameterType === undefined ||
      (expected.parameterType === null
        ? !rule?.parameter
        : matches(
            rule?.parameter ?? rule ?? machine,
            `rulesets.${name}.parameterType`,
            rule?.parameter?.type,
            expected.parameterType,
          ))
    if (!rule) {
      errors.push(sourceError(machine, "host-ruleset", `Missing required ruleset '${name}'.`))
      continue
    }
    const actual = outlineRuleset(rule)
    const domain = expected.eventDomain
    if (
      expected.hasWildcard &&
      (!actual.hasWildcard || rule.arms.findIndex((a) => a.wildcard) !== rule.arms.length - 1)
    ) {
      errors.push(
        sourceError(
          rule,
          "host-ruleset",
          `Ruleset '${name}' must end with a single '_' fallback arm.`,
        ),
      )
      continue
    }
    if (
      !returns ||
      !parameter ||
      (expected.strategy !== undefined && actual.strategy !== expected.strategy) ||
      (domain !== undefined && !sameDomain(actual.eventDomain, domain)) ||
      ((domain !== undefined || expected.optionalEvent !== undefined) &&
        !!actual.optionalEvent !== !!expected.optionalEvent) ||
      (expected.hasWildcard === false && actual.hasWildcard)
    )
      errors.push(
        sourceError(
          rule,
          "host-ruleset",
          `Ruleset '${name}' must match ${JSON.stringify(expected)}. Found ${JSON.stringify(actual)}.`,
        ),
      )
  }
  if (contract.exact) {
    for (const event of events)
      if (contract.events && !Object.hasOwn(contract.events, event.name))
        errors.push(sourceError(event, "host-event", `Unexpected public event '${event.name}'.`))
    for (const rule of machine.rulesets)
      if (contract.rulesets && !Object.hasOwn(contract.rulesets, rule.name))
        errors.push(sourceError(rule, "host-ruleset", `Unexpected ruleset '${rule.name}'.`))
  }
  return errors
}
