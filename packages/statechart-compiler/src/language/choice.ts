import { AstUtils, type ValidationAcceptor } from "langium"
import {
  isChoiceState,
  isHistoryState,
  isCompoundState,
  isConstructorPattern,
  isDataDecl,
  isLiteralPattern,
  isNewtypeDecl,
  isPositionalPatternArg,
  isParallelState,
  type StateNode,
  isWildcardPattern,
  type ChoiceState,
  type Machine,
  type Pattern,
} from "./generated/ast.js"
import { historyDefault, initial } from "./state-entry.js"
import { literalType, type ValueType, type ValueTypes } from "./value-types.js"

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
  const result = types.resolve(rule.returnType)
  // collect lifts a scalar item declaration to an array in the v6 evaluator.
  if (rule.strategy === "collect") {
    const [item] = result
    if (result.length !== 1 || !item || typeof item === "string" || !("element" in item))
      return [{ element: result }]
  }
  return result
}

// A payload test such as Outcome.Fail("timeout") covers only part of the variant.
// Bindings and wildcards impose no such restriction.
function fullKey(pattern: Pattern): string | undefined {
  if (isLiteralPattern(pattern)) return pattern.value ? literalType(pattern.value) : "null"
  if (
    isConstructorPattern(pattern) &&
    pattern.args.every((arg) =>
      isPositionalPatternArg(arg) ? !arg.literal : isWildcardPattern(arg.pattern),
    )
  )
    return pattern.name
}

function missingKeys(subject: ValueType, types: ValueTypes, covered: Set<string>) {
  const missing = new Set<string>()
  const primitives = ["number", "string", "boolean"].filter((name) => covered.has(name))
  for (const atom of subject) {
    if (typeof atom !== "string") return ["_"]
    const decl = types.declarations.get(atom)
    if (isDataDecl(decl)) {
      for (const variant of decl.variants) {
        const key = `${atom}.${variant.name}`
        if (!covered.has(key)) missing.add(key)
      }
    } else if (atom === "boolean" && !covered.has(atom)) {
      for (const key of ["true", "false"]) if (!covered.has(key)) missing.add(key)
    } else if (!covered.has(atom) && (atom === "any" || !types.accepts(primitives, [atom]))) {
      if (
        atom !== "null" &&
        !isNewtypeDecl(decl) &&
        !types.accepts(["number", "string", "boolean"], [atom])
      )
        return ["_"]
      missing.add(atom)
    }
  }
  return [...missing]
}

export function checkChoice(
  node: ChoiceState,
  machine: Machine,
  context: ValueType,
  types: ValueTypes,
  accept: ValidationAcceptor,
): ValueType {
  const subject = selectorType(node, machine, context, types, accept)
  const covered = new Set<string>()
  let fallback = false
  for (const arm of node.arms) {
    if (arm.actions.length)
      accept("error", "Choice branches cannot run actions. Use assign to update context.", {
        node: arm.actions[0]!,
      })
    if (fallback) accept("error", "Unreachable choice arm after wildcard '_'.", { node: arm })
    if (isWildcardPattern(arm.pattern)) fallback = true
    const key = fullKey(arm.pattern)
    const name = isConstructorPattern(arm.pattern) ? arm.pattern.name : key
    if (name && covered.has(name))
      accept("error", `Duplicate choice arm for '${name}'.`, { node: arm.pattern })
    if (key) covered.add(key)
  }
  if (subject && !fallback) {
    const missing = missingKeys(subject, types, covered)
    if (missing.length)
      accept(
        "error",
        `Non-exhaustive choice '${node.name}': missing branch(es) ${missing.join(", ")}.`,
        { node, property: "selector" },
      )
  }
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
