import { eventReferences } from "./event-references.js"
import { checkCoverage, selectorResult } from "./pattern-coverage.js"
import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import {
  isAfterTransition,
  isChoiceState,
  isCompletionTransition,
  isDirectTransitionBody,
  isHistoryState,
  isCompoundState,
  isInvokeBranch,
  isMatchArm,
  isParallelState,
  isRegion,
  isStateNode,
  type Assignment,
  type EventDecl,
  type HistoryState,
  type StateNode,
  type ChoiceState,
  type Machine,
} from "./generated/ast.js"
import { historyDefault, initial, lineage } from "./state-entry.js"
import { hasRuleFallback } from "./optional-events.js"
import type { ValueType, ValueTypes } from "./value-types.js"

function selectorType(
  node: ChoiceState,
  machine: Machine,
  context: ValueType,
  types: ValueTypes,
  accept: ValidationAcceptor,
): ValueType | undefined {
  const [name, ...path] = node.selector.split(".")
  const info = { node, property: "selector" } as const
  if (path.length) {
    if (name !== "ctx") {
      accept("error", "Choice selector must be a ruleset name or a ctx field path.", {
        ...info,
        code: "invalid-choice-selector",
      })
      return
    }
    const type = types.project(context, path)
    if (!type)
      accept("error", `Unknown context path '${node.selector}'.`, {
        ...info,
        code: "unknown-field",
      })
    return type
  }
  const rule = machine.rulesets.find((r) => r.name === name)
  if (!rule) {
    accept("error", `Unknown ruleset '${name}' in choice '${node.name}'.`, {
      ...info,
      code: "unknown-choice-ruleset",
    })
    return
  }
  if ((!rule.strategy || rule.strategy === "first") && !hasRuleFallback(rule))
    accept(
      "error",
      rule.domain?.wrapper
        ? `Choice ruleset '${name}' needs unguarded Some and None coverage.`
        : `Choice ruleset '${name}' needs a wildcard '_' fallback.`,
      { ...info, code: "choice-rule-fallback" },
    )
  return selectorResult(rule, types)
}

export function checkChoice(
  node: ChoiceState,
  machine: Machine,
  context: ValueType,
  types: ValueTypes,
  accept: ValidationAcceptor,
): ValueType {
  const subject = selectorType(node, machine, context, types, accept)
  for (const arm of node.arms) {
    if (arm.actions.length)
      accept("error", "Choice branches cannot run actions. Use assign to update context.", {
        node: arm.actions[0]!,
        code: "choice-action",
      })
  }
  if (subject) checkCoverage(node, subject, types, accept)
  return subject ?? ["any"]
}

// A transient choice can be recorded if it leaves the history parent, or if
// an active choice in another region exits the parent in the same microstep.
function canRemember(choice: ChoiceState, parent: HistoryState["$container"]) {
  function leaves(source: ChoiceState, boundary: HistoryState["$container"]) {
    return source.arms.some(
      (arm) =>
        arm.target.ref &&
        !AstUtils.hasContainerOfType(arm.target.ref.$container, (n) => n === boundary),
    )
  }
  if (leaves(choice, parent)) return true
  for (const region of lineage(choice)) {
    if (!isRegion(region)) continue
    // If the history is inside this region, crossing from its sibling
    // already resets it, even when the destination is in this region.
    const shared = AstUtils.hasContainerOfType(region.$container, (n) => n === parent)
    for (const sibling of region.$container.regions) {
      if (sibling === region) continue
      if (
        AstUtils.streamAllContents(sibling).some(
          (n) => isChoiceState(n) && leaves(n, shared ? parent : sibling),
        )
      )
        return true
    }
  }
  return false
}

// A parallel state enters every region immediately. A stable sibling does
// not stop the other regions from routing through their initial choices.
function* entryChoices(
  target?: StateNode,
  restore = false,
  seen = new Set<StateNode>(),
): Generator<ChoiceState> {
  if (!target || seen.has(target)) return
  seen.add(target)
  if (isChoiceState(target)) yield target
  else if (isHistoryState(target)) {
    yield* entryChoices(historyDefault(target), restore, seen)
    if (!restore) return
    // Shallow history restarts a remembered child at its defaults. Deep
    // history restores leaves, including any choice active during exit.
    const parent = target.$container
    const candidates =
      target.mode === "shallow"
        ? parent.children
        : AstUtils.streamAllContents(parent).filter(isChoiceState)
    for (const child of candidates) {
      if (isChoiceState(child)) {
        if (canRemember(child, parent)) yield* entryChoices(child, restore, seen)
      } else if (isCompoundState(child) || isParallelState(child))
        yield* entryChoices(child, restore, seen)
    }
  } else if (isCompoundState(target)) yield* entryChoices(initial(target), restore, seen)
  else if (isParallelState(target))
    for (const region of target.regions) yield* entryChoices(initial(region), restore, seen)
}

type Edge = Assignment["$container"]

function* edgeChoices(edge: Edge, restore: boolean) {
  const target = edge.target?.ref
  if (!target) return
  const source = AstUtils.getContainerOfType(edge, isStateNode)!
  const active = new Set(lineage(source))
  const reenter = "reenter" in edge && edge.reenter
  if (!reenter && !isChoiceState(source)) {
    // Mirror the targetless transitions emitted by v6 for retained inputs
    // and self-transitions with state schemas anywhere in the subtree.
    if (isCompoundState(target) && target.params.length && active.has(target)) return
    if (
      target === source &&
      AstUtils.streamAst(target).some(
        (n) => isCompoundState(n) && (n.params.length > 0 || n.refinements.length > 0),
      )
    )
      return
  }
  const seen = new Set<StateNode>()
  yield* entryChoices(target, restore, seen)
  // A direct target skips its ancestors' initial transitions. Each newly
  // entered parallel region still starts all of its siblings at their defaults.
  for (const node of lineage(target)) {
    if (!isRegion(node) || active.has(node)) continue
    if (source === node.$container && !reenter) continue
    for (const sibling of node.$container.regions)
      if (sibling !== node) yield* entryChoices(initial(sibling), restore, seen)
  }
}

// A chain of choices keeps its entering event. Propagate each pair once,
// including through default children, without walking beyond a stable state.
export function choiceTriggers(machine: Machine, nodes?: readonly AstNode[]) {
  type Trigger = EventDecl | "lifecycle"
  const triggers = new Map<ChoiceState, Set<Trigger>>()
  if (!(nodes ?? AstUtils.streamAllContents(machine)).some(isChoiceState)) return triggers
  const startup = new Set<ChoiceState>()
  const pending: [ChoiceState, Trigger | "startup"][] = []
  function record(choice: ChoiceState, trigger: Trigger) {
    const seen = triggers.get(choice) ?? new Set<Trigger>()
    if (seen.has(trigger)) return false
    seen.add(trigger)
    triggers.set(choice, seen)
    return true
  }
  function enter(choices: Iterable<ChoiceState>, trigger: Trigger | "startup" | undefined) {
    if (!trigger) return
    for (const choice of choices) {
      if (trigger === "startup") {
        if (startup.has(choice)) continue
        startup.add(choice)
      } else if (!record(choice, trigger)) continue
      pending.push([choice, trigger])
    }
  }
  enter(entryChoices(initial(machine)), "startup")
  for (const edge of nodes ?? AstUtils.streamAllContents(machine)) {
    if (isDirectTransitionBody(edge)) {
      for (const ref of eventReferences(edge.$container)) enter(edgeChoices(edge, true), ref.ref)
    } else if (isAfterTransition(edge) || isCompletionTransition(edge) || isInvokeBranch(edge))
      enter(edgeChoices(edge, true), "lifecycle")
    else if (isMatchArm(edge)) {
      const body = edge.$container
      if (isInvokeBranch(body)) enter(edgeChoices(edge, true), "lifecycle")
      else
        for (const ref of eventReferences(body.$container)) enter(edgeChoices(edge, true), ref.ref)
    }
  }
  for (const [choice, trigger] of pending)
    for (const arm of choice.arms) enter(edgeChoices(arm, trigger !== "startup"), trigger)
  for (const choice of startup) record(choice, "lifecycle")
  return triggers
}

// Reverse reachability from stable targets. A cycle with an exit may terminate
// after an assign, but a closed set of choices cannot yield to the actor.
export function checkChoiceCycles(choices: ChoiceState[], accept: ValidationAcceptor) {
  const incoming = new Map<ChoiceState, ChoiceState[]>()
  const escapes = new Set<ChoiceState>()
  for (const choice of choices) {
    for (const arm of choice.arms) {
      const target = arm.target.ref
      // Retaining input requires a targetless transition, forbidden on a choice.
      if (
        isCompoundState(target) &&
        target.params.length &&
        AstUtils.hasContainerOfType(choice, (n) => n === target)
      ) {
        accept(
          "error",
          `Choice cannot target active ancestor '${target.name}' and retain its input.`,
          {
            node: arm,
            property: "target",
            code: "choice-ancestor-target",
          },
        )
        continue
      }
      const next = [...entryChoices(target)]
      if (!next.length) escapes.add(choice)
      for (const route of next) {
        const sources = incoming.get(route) ?? []
        sources.push(choice)
        incoming.set(route, sources)
      }
    }
  }
  for (const choice of escapes) for (const source of incoming.get(choice) ?? []) escapes.add(source)
  for (const node of choices)
    if (!escapes.has(node))
      accept("error", `Choice '${node.name}' leads to a cycle without an exit.`, {
        node,
        property: "name",
        code: "choice-cycle",
      })
}
