import { AstUtils, type ValidationAcceptor } from "langium"
import {
  isActionDecl,
  isActorDecl,
  isAfterTransition,
  isDelayDecl,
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
      if (seen.has(name)) accept("error", `Duplicate service requirement '${name}'.`, info)
      else if (entries && entries.length > 1)
        accept("error", `Ambiguous service '${name}' in this module.`, info)
      else if (!isServiceDecl(entries?.[0]))
        accept("error", `Unknown service '${name}' in this module.`, info)
      seen.add(name)
    })
  }

  function checkSlots(
    kind: keyof typeof names,
    slots: (ActorDecl | ActionDecl | GuardDecl | DelayDecl)[],
  ) {
    for (const [i, node] of slots.entries()) {
      const info = { node, property: "name" } as const
      if (names[kind].has(node.name)) accept("error", `Duplicate ${kind} '${node.name}'.`, info)
      names[kind].add(node.name)
      if (isActorDecl(node) || isActionDecl(node)) checkRequirements(node)
      // Slot declarations have no separators. Without this check a misplaced
      // clause would silently declare two extra slots named "requires" and "Audit".
      if (
        !i ||
        i === slots.length - 1 ||
        isActorDecl(node) ||
        (isActionDecl(node) && node.requirements.length) ||
        (!isDelayDecl(node) && node.params.length)
      )
        continue
      // A bare "fails" between other slots is a name unless a visible type follows.
      const next = slots[i + 1]!.name
      const misplacedFails =
        node.name === "fails" &&
        (builtinTypeArity.has(next) ||
          machine.typeDecls.some((t) => t.name === next) ||
          declarations.some((t) => t.name === next))
      if ((node.name === "requires" && !isActionDecl(node)) || misplacedFails)
        accept(
          "error",
          `${node.$type.replace("Decl", "")} declarations cannot specify '${node.name}'.`,
          info,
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
  for (const node of AstUtils.streamAllContents(machine))
    if (isAfterTransition(node) && isNamedDelay(node.delay) && !names.delay.has(node.delay))
      accept("error", `Unknown delay '${node.delay}' in machine '${machine.name}'.`, {
        node,
        property: "delay",
      })
}
