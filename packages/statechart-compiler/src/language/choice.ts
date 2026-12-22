import { AstUtils, type ValidationAcceptor } from "langium"
import {
  isChoiceState,
  isCompoundState,
  isConstructorPattern,
  isDataDecl,
  isLiteralPattern,
  isNewtypeDecl,
  isPositionalPatternArg,
  isWildcardPattern,
  type ChoiceState,
  type Machine,
  type Pattern,
} from "./generated/ast.js"
import { initial } from "./state-entry.js"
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
  return types.resolve(rule.returnType)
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
    } else if (!covered.has(atom)) {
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

// Reverse reachability from stable targets. A cycle with an exit may terminate
// after an assign, but a closed set of choices cannot yield to the actor.
export function checkChoiceCycles(choices: ChoiceState[], accept: ValidationAcceptor) {
  const incoming = new Map<ChoiceState, ChoiceState[]>()
  const escapes = new Set<ChoiceState>()
  for (const choice of choices) {
    for (const arm of choice.arms) {
      let target = arm.target.ref
      // A parameterized ancestor keeps its current child. Other compounds
      // immediately enter their explicit or implicit initial state.
      if (
        isCompoundState(target) &&
        target.params.length &&
        AstUtils.hasContainerOfType(choice, (n) => n === target)
      )
        target = choice
      while (isCompoundState(target)) target = initial(target)
      if (!isChoiceState(target)) escapes.add(choice)
      else {
        const sources = incoming.get(target) ?? []
        sources.push(choice)
        incoming.set(target, sources)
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
