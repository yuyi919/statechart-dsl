import { GrammarUtils, type AstNode, type LangiumParser } from "langium"
import {
  isEventsSection,
  isInputSection,
  type ActionDecl,
  type ActorDecl,
  type Machine,
  type Model,
  type Param,
  type TypeExpr,
} from "../../language/generated/ast.js"
import { rulesetReturnType } from "../../language/ruleset-result.js"
import type { HostScenario } from "./scenario.js"
import { signatureMatcher } from "./signature.js"
import {
  operationSlots,
  outlineRuleset,
  type OperationSlot,
  type ParameterOutline,
} from "./outline.js"
import { disallowedCapabilities, type HostCapability } from "./capabilities.js"
import type { LiveDiagnostic, RuleStrategyKind } from "../live-types.js"

type Fields = Readonly<Record<string, string>>

type SlotGroup<K extends OperationSlot["kind"], Details = unknown> = Readonly<
  Record<
    string,
    {
      /** Optional cross-checks when copying a slot from outline. */
      readonly kind?: K
      readonly name?: string
      /** Complete ordered list of declared parameters, excluding runtime scope and signal. */
      readonly input?: readonly ParameterOutline[]
      readonly success?: string
    } & Details
  >
>

type WithServices = {
  /** Complete, unordered set of declared dependencies. An empty list forbids requires. */
  readonly requirements?: readonly string[]
}

/** Opting in requires exactly one machine in the independently validated document.
 * Types use StateClause signatures, preserving names and ignoring union and field order. */
export interface HostContract {
  readonly machineName?: string
  /** Root initial reference only. null requires its absence. */
  readonly initial?: string | null
  /** After static checks, require each supplied offline scenario to pass before binding. */
  readonly scenarios?: readonly HostScenario[]
  /** Independent upper bound. Omitting it imposes no capability restrictions. */
  readonly allowedCapabilities?: readonly HostCapability[]
  /** Required top-level service declarations. */
  readonly services?: readonly string[]
  readonly actions?: SlotGroup<"action", WithServices>
  readonly guards?: SlotGroup<"guard", { readonly optional?: boolean }>
  readonly actors?: SlotGroup<
    "actor",
    WithServices & {
      readonly returnType?: string
      readonly failure?: string
    }
  >
  readonly delays?: SlotGroup<"delay">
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
  /** Reject additions only in specified event, ruleset, service and slot groups. */
  readonly exact?: boolean
}

export interface SourceOptions {
  readonly contract?: HostContract
}

export function sourceError(
  node: AstNode | undefined,
  code: string,
  message: string,
  property?: string,
  index?: number,
): LiveDiagnostic {
  const cst = node?.$cstNode
  const token = property ? GrammarUtils.findNodeForProperty(cst, property, index) : undefined
  const range = token?.range ?? cst?.range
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
  function matches(
    owner: AstNode,
    path: string,
    actual: TypeExpr | string | undefined,
    text: string,
    property?: string,
  ) {
    const result = compare(actual, text)
    if (result.error)
      errors.push(
        sourceError(
          owner,
          "host-signature",
          `Invalid type signature at ${path}. ${result.error}`,
          property,
        ),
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
  const initial = machine.initial?.$refText ?? null
  if (contract.initial !== undefined && initial !== contract.initial)
    errors.push(
      sourceError(
        machine,
        "host-initial",
        `Expected initial ${JSON.stringify(contract.initial)}, found ${JSON.stringify(initial)}.`,
        machine.initial ? "initial" : "name",
      ),
    )
  if (contract.allowedCapabilities)
    for (const { node, capability } of disallowedCapabilities(model, contract.allowedCapabilities))
      errors.push(
        sourceError(
          node,
          "host-capability",
          `Model uses a disallowed capability at allowedCapabilities.${capability}.`,
          "name" in node ? "name" : undefined,
        ),
      )
  if (contract.services)
    checkServices(machine, "services", contract.services, !!contract.exact, errors)
  if (groups.some((group) => contract[group] !== undefined))
    checkSlots(machine, contract, matches, errors)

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

function checkServices(
  owner: Machine | ActionDecl | ActorDecl,
  path: string,
  expected: readonly string[],
  exact: boolean,
  errors: LiveDiagnostic[],
) {
  const services = owner.$type === "Machine" ? owner.$container.services : undefined
  const names =
    owner.$type === "Machine" ? owner.$container.services.map((s) => s.name) : owner.requirements
  const declared = new Set(names)
  const required = new Set<string>()
  for (const name of expected) {
    if (required.has(name) || !declared.has(name)) {
      const reason = required.has(name) ? "Duplicate" : "Missing"
      errors.push(
        sourceError(owner, "host-service", `${reason} service at ${path}.${name}.`, "name"),
      )
    }
    required.add(name)
  }
  if (!exact) return
  for (const [index, name] of names.entries()) {
    if (required.has(name)) continue
    errors.push(
      sourceError(
        services?.[index] ?? owner,
        "host-service",
        `Unexpected service at ${path}.${name}.`,
        services ? "name" : "requirements",
        services ? undefined : index,
      ),
    )
  }
}

const groups = ["actions", "guards", "actors", "delays"] as const
type ExpectedSlot = NonNullable<HostContract[(typeof groups)[number]]>[string]
type Matches = (
  owner: AstNode,
  path: string,
  actual: TypeExpr | string | undefined,
  text: string,
  property?: string,
) => boolean

function checkSlots(
  machine: Machine,
  contract: HostContract,
  matches: Matches,
  errors: LiveDiagnostic[],
) {
  const declarations = operationSlots(machine)
  const byPath = new Map(declarations.map((decl) => [`${decl.slot.kind}s.${decl.slot.name}`, decl]))
  const byName = new Map(declarations.map((decl) => [decl.slot.name, decl]))
  for (const group of groups) {
    const allowed = contract[group]
    if (!allowed) continue
    for (const [name, expected] of Object.entries<ExpectedSlot>(allowed)) {
      const path = `${group}.${name}`
      const declaration = byPath.get(path)
      const other = byName.get(name)
      const owner = declaration?.node ?? other?.node ?? machine
      if (!declaration) {
        const found = other ? ` Found ${other.slot.kind}s.${name}.` : ""
        errors.push(
          sourceError(owner, "host-slot", `Missing required slot ${path}.${found}`, "name"),
        )
      }
      const node = declaration?.node
      const slot = declaration?.slot
      function mismatch(
        field: string,
        wanted: unknown,
        actual: unknown,
        target?: AstNode,
        property?: string,
      ) {
        if (!slot) return
        const key = `${path}.${field}`
        const message =
          wanted === undefined
            ? `Unexpected ${key} (${JSON.stringify(actual)}).`
            : actual === undefined
              ? `Missing ${key} (expected ${JSON.stringify(wanted)}).`
              : `Expected ${key} to be ${JSON.stringify(wanted)}, found ${JSON.stringify(actual)}.`
        errors.push(sourceError(target ?? owner, "host-slot", message, target ? property : "name"))
      }
      if (expected.kind !== undefined && expected.kind !== slot?.kind)
        mismatch("kind", expected.kind, slot?.kind)
      if (expected.name !== undefined && expected.name !== name)
        mismatch("name", expected.name, name)
      if ("optional" in expected && expected.optional !== undefined) {
        const optional = slot?.kind === "guard" && !!slot.optional
        if (optional !== expected.optional) mismatch("optional", expected.optional, optional)
      }
      if (expected.input) {
        const params = node && "params" in node ? node.params : []
        for (const [index, parameter] of expected.input.entries()) {
          const param = params[index]
          const key = `input[${index}]`
          const valid = matches(
            param?.type ?? owner,
            `${path}.${key}.type`,
            param?.type,
            parameter.type,
            param ? undefined : "name",
          )
          if (!param) mismatch(key, parameter, undefined)
          else if (param.name !== parameter.name)
            mismatch(`${key}.name`, parameter.name, param.name, param, "name")
          else if (!valid)
            mismatch(`${key}.type`, parameter.type, slot?.input[index]?.type, param.type)
        }
        for (const [index, param] of params.entries())
          if (index >= expected.input.length)
            mismatch(`input[${index}]`, undefined, param.name, param, "name")
      }
      function checkType(
        field: "success" | "returnType" | "failure",
        text: string | undefined,
        projected: string | undefined,
        target?: TypeExpr,
      ) {
        if (text === undefined) return
        // Direct declarations already have an AST. Only computed successes
        // and implicit failures need to parse the projection.
        const actual = field === "success" ? projected : (target ?? projected)
        if (
          !matches(target ?? owner, `${path}.${field}`, actual, text, target ? undefined : "name")
        )
          mismatch(field, text, projected, target)
      }
      const actor = node?.$type === "ActorDecl" ? node : undefined
      const result = slot?.kind === "actor" ? slot : undefined
      checkType("success", expected.success, slot?.success, actor?.returnType)
      if ("returnType" in expected)
        checkType("returnType", expected.returnType, result?.returnType, actor?.returnType)
      if ("failure" in expected)
        checkType("failure", expected.failure, result?.failure, actor?.failure)
      if ("requirements" in expected && expected.requirements && node && "requirements" in node)
        checkServices(node, `${path}.requirements`, expected.requirements, true, errors)
    }
  }
  if (contract.exact)
    for (const [path, { slot, node }] of byPath) {
      const group = contract[`${slot.kind}s`]
      if (group && !Object.hasOwn(group, slot.name))
        errors.push(sourceError(node, "host-slot", `Unexpected slot ${path}.`, "name"))
    }
}
