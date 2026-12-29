import {
  AstUtils,
  DefaultScopeProvider,
  EMPTY_SCOPE,
  MapScope,
  type AstNode,
  type AstNodeDescription,
  type ReferenceInfo,
  type Scope,
} from "langium"
import {
  isActionCall,
  isActionDecl,
  isActionsSection,
  isActorDecl,
  isActorsSection,
  isCompoundState,
  isInternalEventsSection,
  isEmittedSection,
  isEventsSection,
  isEventDomain,
  isGuardCall,
  isGuardDecl,
  isGuardsSection,
  isInvoke,
  isMachine,
  isMatchTransitionBody,
  isRulesetGuard,
  isParallelState,
  isRegion,
  isStateNode,
  type Machine,
  type StateNode,
} from "./generated/ast.js"

export function inputEvents(machine: Machine) {
  return machine.sections
    .filter((s) => isEventsSection(s) || isInternalEventsSection(s))
    .flatMap((section) => section.events)
}

export function eventTargets(machine: Machine, kind: "raise" | "emit") {
  const section = kind === "raise" ? isInternalEventsSection : isEmittedSection
  return machine.sections.flatMap((s) => (section(s) ? s.events : []))
}

export class StatechartScopeProvider extends DefaultScopeProvider {
  override getScope(context: ReferenceInfo): Scope {
    const container = context.container
    const property = context.property

    const machine = AstUtils.getContainerOfType(container, isMachine)
    if (!machine) {
      return EMPTY_SCOPE
    }

    if (
      (isEventDomain(container) && property === "events") ||
      property === "event" ||
      property === "additionalEvents"
    ) {
      return this.createScopeForNodes(inputEvents(machine))
    }

    if (isActionCall(container) && property === "action") {
      if (container.kind) return this.createScopeForNodes(eventTargets(machine, container.kind))
      const actions = machine.sections
        .filter(isActionsSection)
        .flatMap((section) => section.actions)
        .filter(isActionDecl)
      return this.createScopeForNodes(actions)
    }

    if (isGuardCall(container) && property === "guard") {
      const guards = machine.sections
        .filter(isGuardsSection)
        .flatMap((section) => section.guards)
        .filter(isGuardDecl)
      return this.createScopeForNodes(guards)
    }

    if (isInvoke(container) && property === "actor") {
      const actors = machine.sections
        .filter(isActorsSection)
        .flatMap((section) => section.actors)
        .filter(isActorDecl)
      return this.createScopeForNodes(actors)
    }

    if ((isMatchTransitionBody(container) || isRulesetGuard(container)) && property === "ruleset") {
      return this.createScopeForNodes(machine.rulesets)
    }

    if (property === "initial") {
      const directChildren = getDirectChildStates(container)
      return this.createScopeForNodes(directChildren)
    }

    if (property === "target") {
      return this.buildTargetStateScope(container, machine)
    }

    return super.getScope(context)
  }

  private buildTargetStateScope(contextNode: AstNode, machine: Machine): Scope {
    const descriptions: AstNodeDescription[] = []
    const seenNames = new Set<string>()

    const addDesc = (name: string, node: StateNode) => {
      if (node.name && !seenNames.has(name)) {
        seenNames.add(name)
        descriptions.push(this.descriptions.createDescription(node, name))
      }
    }

    const ownerState = AstUtils.getContainerOfType(contextNode, isStateNode)

    if (ownerState?.$container) {
      for (const sibling of getDirectChildStates(ownerState.$container)) {
        addDesc(sibling.name, sibling)
      }
    }

    if (isCompoundState(ownerState)) {
      for (const child of ownerState.children) {
        addDesc(child.name, child)
      }
    }

    for (const [qualifiedName, stateNode] of collectQualifiedStates(machine)) {
      addDesc(qualifiedName, stateNode)
    }

    for (const topState of machine.states) {
      addDesc(topState.name, topState)
    }

    return new MapScope(descriptions)
  }
}

export function getDirectChildStates(container: AstNode): StateNode[] {
  if (isMachine(container)) {
    return container.states
  }
  if (isCompoundState(container)) {
    return container.children
  }
  if (isRegion(container)) {
    return container.children
  }
  return []
}

export function collectQualifiedStates(machine: Machine): Array<[string, StateNode]> {
  const result: Array<[string, StateNode]> = []

  const visitState = (state: StateNode, prefix: string) => {
    const qName = prefix ? `${prefix}.${state.name}` : state.name
    result.push([qName, state])

    if (isCompoundState(state)) {
      for (const child of state.children) {
        visitState(child, qName)
      }
    } else if (isParallelState(state)) {
      for (const region of state.regions) {
        const regionPrefix = `${qName}.${region.name}`
        for (const child of region.children) {
          visitState(child, regionPrefix)
        }
      }
    }
  }

  for (const state of machine.states) {
    visitState(state, "")
  }

  return result
}
