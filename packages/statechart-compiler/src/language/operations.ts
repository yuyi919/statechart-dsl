import type { ValidationAcceptor } from "langium"
import { machineAnalysis } from "./machine-analysis.js"
import {
  isActionDecl,
  isActorDecl,
  isDelayDecl,
  isGuardDecl,
  isServiceDecl,
  type ActionDecl,
  type ActorDecl,
  type DelayDecl,
  type GuardDecl,
  type Machine,
} from "./generated/ast.js"
import { isNamedDelay } from "./duration.js"
import { builtinTypeArity } from "./value-types.js"
import { getModuleSymbols } from "./module-symbols.js"

type Slot = ActorDecl | ActionDecl | GuardDecl | DelayDecl

function isBareSlot(slot: Slot) {
  return (
    isDelayDecl(slot) ||
    (!isActorDecl(slot) &&
      !slot.params.length &&
      !(isGuardDecl(slot) && slot.body) &&
      (!isActionDecl(slot) || !slot.requirements.length))
  )
}

export function checkOperations(machine: Machine, accept: ValidationAcceptor) {
  const { byName, declarations } = getModuleSymbols(machine.$container)
  const names = {
    actor: new Set<string>(),
    action: new Set<string>(),
    guard: new Set<string>(),
    delay: new Set<string>(),
  }

  function checkRequirements(node: ActorDecl | ActionDecl) {
    const seen = new Set<string>()
    node.requirements.forEach((name, index) => {
      const info = { node, property: "requirements", index } as const
      const entries = byName.get(name)
      if (seen.has(name))
        accept("error", `Duplicate service requirement '${name}'.`, {
          ...info,
          code: "duplicate-service-requirement",
        })
      else if (entries && entries.length > 1)
        accept("error", `Ambiguous service '${name}' in this module.`, {
          ...info,
          code: "ambiguous-service",
        })
      else if (!isServiceDecl(entries?.[0]))
        accept("error", `Unknown service '${name}' in this module.`, {
          ...info,
          code: "unknown-service",
        })
      seen.add(name)
    })
  }

  function checkSlots(kind: keyof typeof names, slots: Slot[]) {
    for (const [i, node] of slots.entries()) {
      const info = { node, property: "name" } as const
      if (names[kind].has(node.name))
        accept("error", `Duplicate ${kind} '${node.name}'.`, {
          ...info,
          code: "duplicate-operation",
        })
      names[kind].add(node.name)
      if (isActorDecl(node) || isActionDecl(node)) checkRequirements(node)
      // Slot declarations have no separators. Without this check a misplaced
      // clause would silently declare two extra slots named "requires" and "Audit".
      const next = slots[i + 1]
      if (!i || !next || !isBareSlot(node)) continue
      // Parameters or requirements always start a separate slot, even if it shares a type name.
      const misplacedFails =
        node.name === "fails" &&
        isBareSlot(next) &&
        (builtinTypeArity.has(next.name) ||
          machine.typeDecls.some((t) => t.name === next.name) ||
          declarations.some((t) => t.name === next.name))
      if ((node.name === "requires" && !isActionDecl(node)) || misplacedFails)
        accept(
          "error",
          `${node.$type.replace("Decl", "")} declarations cannot specify '${node.name}'.`,
          { ...info, code: "invalid-operation-clause" },
        )
    }
  }
  for (const section of machine.sections) {
    switch (section.$type) {
      case "ActorsSection":
        checkSlots("actor", section.actors)
        break
      case "ActionsSection":
        checkSlots("action", section.actions)
        break
      case "GuardsSection":
        checkSlots("guard", section.guards)
        break
      case "DelaysSection":
        checkSlots("delay", section.delays)
        break
    }
  }
  for (const node of machineAnalysis(machine, accept).delays)
    if (isNamedDelay(node.delay) && !names.delay.has(node.delay))
      accept("error", `Unknown delay '${node.delay}' in machine '${machine.name}'.`, {
        node,
        property: "delay",
        code: "unknown-delay",
      })
}
