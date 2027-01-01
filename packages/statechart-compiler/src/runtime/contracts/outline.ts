import {
  isCompoundState,
  isInputSection,
  isMachine,
  isNamedTypeRef,
  isOutputSection,
  isParenType,
  isTypeAliasDecl,
  type ActionDecl,
  type ActorDecl,
  type GuardDecl,
  type DelayDecl,
  type Machine,
  type Param,
  type StateNode,
  type RulesetDecl,
  type TypeExpr,
} from "../../language/generated/ast.js"
import { builtinArities } from "../../language/builtin-adt.js"
import { getModuleSymbols, typeDeclaration } from "../../language/module-symbols.js"
import { renderTypeExpr } from "../../language/render-type.js"

import { domainNames } from "../../language/event-domains.js"
import { rulesetReturnType } from "../../language/ruleset-result.js"
import type { RuleStrategyKind } from "../live-types.js"
import { collapseRepeatedUnion } from "./signature.js"

export interface RulesetOutline {
  readonly eventDomain?: readonly string[]
  readonly optionalEvent?: true
  readonly parameter?: { readonly name: string; readonly type: string }
  readonly name: string
  readonly strategy: RuleStrategyKind
  readonly returnType: string
  readonly armCount: number
  readonly hasWildcard: boolean
}

export function outlineRuleset(rs: RulesetDecl): RulesetOutline {
  return Object.freeze({
    name: rs.name ?? "",
    ...(rs.domain && { eventDomain: Object.freeze(domainNames(rs.domain)!) }),
    ...(rs.domain?.wrapper && { optionalEvent: true as const }),
    ...(rs.parameter && {
      parameter: Object.freeze({
        name: rs.parameter.name,
        type: renderTypeExpr(rs.parameter.type),
      }),
    }),
    strategy: rs.strategy ?? "first",
    returnType: renderTypeExpr(rulesetReturnType(rs)),
    armCount: rs.arms.length,
    hasWildcard: rs.arms.some((a) => Boolean(a.wildcard)),
  })
}

export interface ParameterOutline {
  readonly name: string
  readonly type: string
}
export interface SignatureOutline {
  readonly name: string
  readonly input: readonly ParameterOutline[]
}

// Same namespaces as the v6 factory. Requirements are declared upper bounds,
// never actual dependencies inferred from an implementation.
export type SlotOutline = SignatureOutline &
  (
    | {
        readonly kind: "actor"
        readonly returnType: string
        readonly success: string
        readonly failure: string
        readonly requirements: readonly string[]
      }
    | {
        readonly kind: "action"
        readonly success: "void"
        readonly requirements: readonly string[]
      }
    | { readonly kind: "guard"; readonly success: "boolean"; readonly optional?: true }
    | { readonly kind: "delay"; readonly success: "number" }
    | { readonly kind: "child"; readonly machine: string; readonly success: string | null }
  )

export interface MachineContracts {
  readonly input: readonly ParameterOutline[]
  readonly output: string | null
  readonly events: readonly SignatureOutline[]
  readonly internalEvents: readonly SignatureOutline[]
  readonly emitted: readonly SignatureOutline[]
  readonly slots: readonly SlotOutline[]
}

function parameters(params: readonly Param[]) {
  return Object.freeze(
    params.map((p) => Object.freeze({ name: p.name, type: renderTypeExpr(p.type) })),
  )
}
export function signature(decl: { name: string; params: Param[] }) {
  return Object.freeze({ name: decl.name, input: parameters(decl.params) })
}
function input(machine: Machine) {
  return parameters(machine.sections.find(isInputSection)?.fields ?? [])
}
function output(machine: Machine) {
  const section = machine.sections.find(isOutputSection)
  return section ? renderTypeExpr(section.type) : null
}

// These containers never forward a payload's "then". Mapped types like
// Readonly<T> can preserve it, so leave them, aliases and unions to Awaited.
const directResults = new Set([
  ...builtinArities.keys(),
  "Array",
  "ReadonlyArray",
  "Set",
  "ReadonlySet",
  "Map",
  "ReadonlyMap",
  "Awaited",
])

function actorSuccess(declared: TypeExpr): string {
  const type = collapseRepeatedUnion(declared)
  const [member] = type.members
  if (member && type.members.length === 1) {
    if (member.arrayDims.length) return renderTypeExpr(type)
    const { base } = member
    if (isParenType(base)) return actorSuccess(base.inner)
    if (!isNamedTypeRef(base)) return renderTypeExpr(type)
    if ((base.name === "Promise" || base.name === "PromiseLike") && base.typeArgs[0])
      return actorSuccess(base.typeArgs[0])
    const direct =
      base.typeArgs.length > 0
        ? directResults.has(base.name)
        : !isTypeAliasDecl(typeDeclaration(base))
    if (direct) return renderTypeExpr(type)
  }
  return `Awaited<${renderTypeExpr(type)}>`
}

type Operation = ActionDecl | GuardDecl | ActorDecl | DelayDecl
export type OperationSlot = Exclude<SlotOutline, { kind: "child" }>

// Keep the declaring node for admission diagnostics. Only the data projection
// escapes in the public outline and Live bundle.
export function operationSlots(machine: Machine) {
  const slots: { node: Operation; slot: OperationSlot }[] = []
  for (const section of machine.sections) {
    switch (section.$type) {
      case "ActionsSection":
        for (const action of section.actions)
          slots.push({
            node: action,
            slot: {
              ...signature(action),
              kind: "action",
              success: "void",
              requirements: Object.freeze([...action.requirements]),
            },
          })
        break
      case "GuardsSection":
        for (const guard of section.guards)
          slots.push({
            node: guard,
            slot: {
              ...signature(guard),
              kind: "guard",
              success: "boolean",
              ...(guard.body && { optional: true as const }),
            },
          })
        break
      case "DelaysSection":
        for (const delay of section.delays)
          slots.push({
            node: delay,
            slot: {
              kind: "delay",
              name: delay.name,
              input: Object.freeze([]),
              success: "number",
            },
          })
        break
      case "ActorsSection":
        for (const actor of section.actors)
          slots.push({
            node: actor,
            slot: {
              ...signature(actor),
              kind: "actor",
              returnType: renderTypeExpr(actor.returnType),
              success: actorSuccess(actor.returnType),
              failure: actor.failure ? renderTypeExpr(actor.failure) : "never",
              requirements: Object.freeze([...actor.requirements]),
            },
          })
        break
    }
  }

  return slots
}

export function outlineContracts(
  machine: Machine,
  states: readonly [string, StateNode][],
): MachineContracts {
  const slots: SlotOutline[] = operationSlots(machine).map(({ slot }) => slot)
  const events: SignatureOutline[] = []
  const internalEvents: SignatureOutline[] = []
  const emitted: SignatureOutline[] = []
  for (const section of machine.sections) {
    switch (section.$type) {
      case "EventsSection":
        events.push(...section.events.map(signature))
        break
      case "InternalEventsSection":
        internalEvents.push(...section.events.map(signature))
        break
      case "EmittedSection":
        emitted.push(...section.events.map(signature))
        break
    }
  }

  const aliases = new Set<string>()
  const { byName } = getModuleSymbols(machine.$container)
  for (const [, state] of states) {
    if (!isCompoundState(state)) continue
    for (const { alias, child } of state.invokes) {
      if (!alias || !child || aliases.has(alias)) continue
      const target = byName.get(child)?.[0]
      if (!isMachine(target)) continue
      aliases.add(alias)
      slots.push({
        kind: "child",
        name: alias,
        machine: child,
        input: input(target),
        success: output(target),
      })
    }
  }
  return Object.freeze({
    input: input(machine),
    output: output(machine),
    events: Object.freeze(events),
    internalEvents: Object.freeze(internalEvents),
    emitted: Object.freeze(emitted),
    slots: Object.freeze(slots.map((slot) => Object.freeze(slot))),
  })
}
