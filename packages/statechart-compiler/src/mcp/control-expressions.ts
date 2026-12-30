import type { ControlSources } from "../ir/lower.js"
import type { GuardIR, MachineIR, MatchArmIR, RuleInputIR, ValueIR } from "../ir/model.js"
import { collectMachineFacts } from "../language/facts-utils.js"
import { isGuardsSection, type Machine } from "../language/generated/ast.js"
import {
  evaluateFactExpr,
  evaluatePredicate,
  evaluateRuleExpr,
  evaluateValueExpr,
  evaluateWithFacts,
  liveBindings,
  matchPattern,
  readPath,
  type EvaluationScope,
} from "../runtime/rule-evaluator.js"
import { factKeys } from "../v6/rule-api.js"
import { maxWork, type SimulationRequest } from "./simulation-input.js"

export type Frame = {
  context: Record<string, unknown>
  event: Record<string, unknown>
  input?: unknown
}

// XState owns transition selection and execution. Resolve leaves through the same
// typed AST, arithmetic, patterns, fact ordering and rule evaluator as live rules.
export function controlExpressions(
  machine: Machine,
  ir: MachineIR,
  sources: ControlSources,
  request: SimulationRequest,
  record: (name: string) => void,
) {
  const { types } = liveBindings(machine.$container, machine, sources.hooks)
  const defaults = new Map(
    machine.sections
      .filter(isGuardsSection)
      .flatMap((s) => s.guards.map((g) => [g.name, g] as const)),
  )
  const factsByName = new Map(collectMachineFacts(machine).map((f) => [f.name, f]))
  const rules = new Map(machine.rulesets.map((r) => [r.name, r]))
  const budget = { count: 0, maxSteps: maxWork }

  function scope({ context, event, input }: Frame): EvaluationScope {
    // Same public timer spelling as the v6 entry/exit and after callbacks.
    const trigger =
      event.type === "xstate.after"
        ? { type: `xstate.after.${String(event.delay)}.${String(event.stateId)}` }
        : event
    return {
      input: { context, event: trigger },
      types,
      owner: machine,
      budget,
      locals: input === undefined ? {} : { input },
      facts: {},
    }
  }
  function value(expr: ValueIR, view: EvaluationScope) {
    const ast = sources.values.get(expr)
    if (!ast) throw new Error("Missing source expression for simulated machine.")
    return evaluateValueExpr(ast, view)
  }

  function select(name: string, call: RuleInputIR, view: EvaluationScope, branchDomain?: string[]) {
    const rule = rules.get(name)!
    const domain = ir.rulesets.find((r) => r.name === name)!.eventDomain
    const argument = call.argument ? value(call.argument, view) : undefined
    const option =
      call.optionalInput === "none"
        ? types.constants.get("Option.None")
        : call.optionalInput === "some"
          ? { _adt: "Option", _tag: "Some", value: view.input.event }
          : undefined
    const input = option ? { context: view.input.context, event: option } : view.input
    // The selector can see wrapped facts. Its continuation sees raw facts
    // common to every trigger on the source edge. Compute their union once.
    const needed = new Set(factKeys(ir, domain, !!call.optionalInput))
    if (branchDomain) for (const key of factKeys(ir, branchDomain)) needed.add(key)
    const facts: Record<string, unknown> = Object.create(null)
    for (const fact of ir.facts) {
      if (!needed.has(fact.name)) continue
      const owner = factsByName.get(fact.name)!
      facts[fact.name] = evaluateFactExpr(owner, {
        owner,
        input: fact.optionalEvent ? input : view.input,
        facts,
        locals: {},
        types,
        budget,
      })
    }
    const result = evaluateWithFacts(rule, { input, argument, facts, types, budget })
    budget.count = result.steps
    return result
  }

  function accepts(guard: GuardIR, view: EvaluationScope): boolean {
    switch (guard.kind) {
      case "and":
        return accepts(guard.left, view) && accepts(guard.right, view)
      case "or":
        return accepts(guard.left, view) || accepts(guard.right, view)
      case "not":
        return !accepts(guard.operand, view)
      case "group":
        return accepts(guard.operand, view)
      case "literalEq":
        return value(guard.field, view) === guard.literal.value
      case "predicate":
        return evaluatePredicate(
          types.predicates.get(guard.path)!,
          guard.args.map((a) => value(a, view)),
          view,
        )
      case "ruleset": {
        const { value: result } = select(guard.name, guard, view)
        if (typeof result !== "boolean")
          throw new TypeError(`Expected boolean from ruleset '${guard.name}'.`)
        return result
      }
      default: {
        const args = guard.args.map((a) => value(a, view))
        const owner = defaults.get(guard.name)!
        const result =
          request.guards.get(guard.name) ??
          evaluateRuleExpr(owner.body!, {
            ...view,
            owner,
            locals: Object.fromEntries(owner.params.map((p, i) => [p.name, args[i]])),
          })
        record(`${guard.name}:${result}`)
        return result
      }
    }
  }

  function match(
    name: string,
    call: RuleInputIR & { arms: MatchArmIR[] },
    view: EvaluationScope,
    domain?: string[],
  ) {
    const decision = name.startsWith("ctx.")
      ? { value: readPath(view.input.context, name.split(".").slice(1)), facts: view.facts }
      : select(name, call, view, domain)
    for (const arm of call.arms) {
      const node = sources.arms.get(arm)!
      const locals = { ...view.locals }
      if (!matchPattern(decision.value, node.pattern, locals, types, budget)) continue
      const matched = { ...view, facts: decision.facts, locals }
      if (!node.whereClause || evaluateRuleExpr(node.whereClause, matched))
        return { arm, view: matched }
    }
  }

  return { scope, value, accepts, match }
}
