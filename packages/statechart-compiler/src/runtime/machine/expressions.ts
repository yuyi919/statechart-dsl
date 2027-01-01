import type { ControlSources } from "../../ir/lower.js"
import type { GuardIR, MachineIR, MatchArmIR, RuleInputIR, ValueIR } from "../../ir/model.js"
import { collectMachineFacts } from "../../language/facts-utils.js"
import { isGuardsSection, type Machine } from "../../language/generated/ast.js"
import {
  checkedScalar,
  evaluateFactExpr,
  evaluatePredicate,
  evaluateRuleExpr,
  evaluateValueExpr,
  evaluateWithFacts,
  matchPattern,
  readPath,
  type EvaluationScope,
} from "../rule-evaluator.js"
import { factKeys } from "../../ir/fact-keys.js"
import type { LiveRuleEvaluation } from "../live-types.js"

export interface ControlOptions {
  readonly guards: Readonly<Record<string, (...args: any[]) => boolean>>
  readonly maxSteps: number
  /** Offline replay also bounds the total work across all callbacks. */
  readonly budget?: EvaluationScope["budget"]
  readonly onGuard?: (name: string, result: boolean) => void
  readonly onRuleStart?: (name: string, frame: Frame) => void
  readonly onRule?: (result: LiveRuleEvaluation, frame: Frame) => void
}

export type Frame = {
  self?: object
  context: Record<string, unknown>
  event: Record<string, unknown>
  input?: unknown
}

type ControlScope = EvaluationScope & { readonly frame: Frame }

// XState owns transition selection and execution. Resolve leaves through the same
// typed AST, arithmetic, patterns, fact ordering and rule evaluator as live rules.
export function controlExpressions(
  machine: Machine,
  ir: MachineIR,
  sources: ControlSources,
  types: EvaluationScope["types"],
  options: ControlOptions,
) {
  const defaults = new Map(
    machine.sections
      .filter(isGuardsSection)
      .flatMap((s) => s.guards.map((g) => [g.name, g] as const)),
  )
  const factsByName = new Map(collectMachineFacts(machine).map((f) => [f.name, f]))
  const rules = new Map(machine.rulesets.map((r) => [r.name, r]))

  function scope(frame: Frame): ControlScope {
    const { context, event, input } = frame
    // Same public timer spelling as the v6 entry/exit and after callbacks.
    const trigger =
      event.type === "xstate.after" && "delay" in event && "stateId" in event
        ? { type: `xstate.after.${String(event.delay)}.${String(event.stateId)}` }
        : event
    return {
      frame,
      input: { context, event: trigger },
      types,
      owner: machine,
      budget: options.budget ?? { count: 0, maxSteps: options.maxSteps },
      locals: input === undefined ? Object.create(null) : { input },
      facts: Object.create(null),
    }
  }
  function value(expr: ValueIR, view: EvaluationScope) {
    const ast = sources.values.get(expr)
    if (!ast) throw new Error("Missing source expression for dynamic machine.")
    if (ast.$container.$type === "FinalState") {
      const output = { ...view, owner: ast.$container }
      return checkedScalar(evaluateValueExpr(ast, output), output)
    }
    return evaluateValueExpr(ast, view)
  }

  function select(name: string, call: RuleInputIR, view: ControlScope, branchDomain?: string[]) {
    options.onRuleStart?.(name, view.frame)
    const { budget } = view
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
    options.onRule?.(result, view.frame)
    return result
  }

  function hostArgs(args: unknown[], view: EvaluationScope) {
    if (ir.context.length) args.push({ context: view.input.context, event: view.input.event })
    return args
  }

  function accepts(guard: GuardIR, view: ControlScope): boolean {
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
        const override = options.guards[guard.name]
        const result = override
          ? override(...hostArgs(args, view))
          : evaluateRuleExpr(owner.body!, {
              ...view,
              owner,
              locals: Object.fromEntries(owner.params.map((p, i) => [p.name, args[i]])),
            })
        if (typeof result !== "boolean")
          throw new TypeError(`Expected boolean from guard '${guard.name}'`)
        options.onGuard?.(guard.name, result)
        return result
      }
    }
  }

  function match(
    name: string,
    call: RuleInputIR & { arms: MatchArmIR[] },
    view: ControlScope,
    domain?: string[],
  ) {
    const decision =
      name === "event.output"
        ? { value: view.input.event?.output, facts: view.facts }
        : name.startsWith("ctx.")
          ? { value: readPath(view.input.context, name.split(".").slice(1)), facts: view.facts }
          : select(name, call, view, domain)
    for (const arm of call.arms) {
      const node = sources.arms.get(arm)!
      const locals = Object.assign(Object.create(null), view.locals)
      if (!matchPattern(decision.value, node.pattern, locals, types, view.budget)) continue
      const matched = { ...view, facts: decision.facts, locals }
      if (!node.whereClause || evaluateRuleExpr(node.whereClause, matched))
        return { arm, view: matched }
    }
  }

  return { scope, value, accepts, match, hostArgs }
}
