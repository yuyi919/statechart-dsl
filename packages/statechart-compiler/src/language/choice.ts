import { checkCoverage, selectorResult } from "./pattern-coverage.js"
import { AstUtils, type ValidationAcceptor } from "langium"
import {
  isChoiceState,
  isHistoryState,
  isCompoundState,
  isParallelState,
  type StateNode,
  type ChoiceState,
  type Machine,
} from "./generated/ast.js"
import { historyDefault, initial } from "./state-entry.js"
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
      accept("error", "Choice selector must be a ruleset name or a ctx field path.", info)
      return
    }
    const type = types.project(context, path)
    if (!type) accept("error", `Unknown context path '${node.selector}'.`, info)
    return type
  }
  const rule = machine.rulesets.find((r) => r.name === name)
  if (!rule) {
    accept("error", `Unknown ruleset '${name}' in choice '${node.name}'.`, info)
    return
  }
  if ((!rule.strategy || rule.strategy === "first") && !rule.arms.some((arm) => arm.wildcard))
    accept("error", `Choice ruleset '${name}' needs a wildcard '_' fallback.`, info)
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
      })
  }
  if (subject) checkCoverage(node, subject, types, accept)
  return subject ?? ["any"]
}

// A parallel state enters every region immediately. A stable sibling does
// not stop the other regions from routing through their initial choices.
function* entryChoices(target?: StateNode): Generator<ChoiceState> {
  if (isChoiceState(target)) yield target
  else if (isHistoryState(target)) yield* entryChoices(historyDefault(target))
  else if (isCompoundState(target)) yield* entryChoices(initial(target))
  else if (isParallelState(target))
    for (const region of target.regions) yield* entryChoices(initial(region))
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
      })
}
