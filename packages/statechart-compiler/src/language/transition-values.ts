import { businessTags } from "./event-domains.js"
import { eventReferences } from "./event-references.js"
import { eventRecord } from "./fact-types.js"
import { AstUtils, type AstNode } from "langium"
import { checkCoverage, selectorResult } from "./pattern-coverage.js"
import { createCallChecks } from "./call-values.js"
import {
  isAfterTransition,
  isCallOrPathValue,
  isChoiceArm,
  isChoiceState,
  isCompletionTransition,
  isCompoundState,
  isDirectTransitionBody,
  isInvokeBranch,
  isMatchTransitionBody,
  isOutputSection,
  isStateNode,
  type Assignment,
  type EventDecl,
  type ChoiceArm,
  type ChoiceState,
  type Invoke,
  type Machine,
  type MatchArm,
  type MatchTransitionBody,
  type RuleExpr,
  type StateNode,
  type TypeExpr,
} from "./generated/ast.js"
import { checkChildInputs } from "./child-invokes.js"
import { checkChoice, checkChoiceCycles } from "./choice.js"
import type { StateEntry } from "./state-entry.js"
import type { ValueType } from "./value-types.js"
import type { ValidationPolicy } from "./machine-analysis.js"
import { bind } from "./value-patterns.js"
import type { Scope, ValueChecks } from "./value-scope.js"

export function createTransitionChecks(
  values: ValueChecks,
  policy: ValidationPolicy,
  entry: StateEntry,
  children: ReadonlyMap<Invoke, Machine>,
  checkWhere: (clause: RuleExpr, scope: Scope) => void,
) {
  const { machine, context, facts, types, accept, check } = values
  const { checkOperations, strictTransitions } = policy
  const choices: ChoiceState[] = []
  const contextOf = (owner: StateNode): ValueType => [
    { fields: [...entry.contextAt(owner).values()] },
  ]
  function stateScope(owner: StateNode) {
    const localCtx = contextOf(owner)
    const scope: Scope = new Map([
      ["ctx", localCtx],
      ["context", localCtx],
    ])
    if (isCompoundState(owner) && owner.params.length)
      scope.set("input", [{ fields: owner.params }])
    return scope
  }

  function checkChildren() {
    for (const [call, child] of children) {
      const scope = stateScope(call.$container)
      checkChildInputs(call, child, accept, (expr, expected) => check(expr, expected, scope))
    }
  }

  const { checkAction, checkGuard, checkLifecycle } = createCallChecks(values, policy, stateScope)

  type Edge = Assignment["$container"]
  function checkEdge(
    edge: Exclude<Edge, MatchArm | ChoiceArm> | MatchTransitionBody | ChoiceState,
    event?: EventDecl,
    shared = false,
  ) {
    const owner = AstUtils.getContainerOfType(edge, isStateNode)!
    const scope = stateScope(owner)
    const fields: { name: string; type: TypeExpr | ValueType }[] = [
      { name: "type", type: [event ? JSON.stringify(event.name) : "string"] },
      ...(event?.params ?? []),
    ]
    let output: ValueType | undefined
    if (isInvokeBranch(edge)) {
      const child = children.get(edge.$container)
      const type = child
        ? child.sections.find(isOutputSection)?.type
        : edge.$container.actor?.ref?.returnType
      if (edge.kind === "onDone") {
        if (type) output = types.resolve(type, !child)
        // Missing declarations already have diagnostics. Only a known child
        // without an output declaration lacks the event.output field.
        else if (!child) output = ["any"]
        if (output) fields.push({ name: "output", type: output })
      } else fields.push({ name: "error", type: ["unknown"] })
    }
    scope.set("event", [{ fields }])

    function checkArms(arms: (MatchArm | ChoiceArm)[], subject: ValueType) {
      for (const arm of arms) {
        const local = new Map(scope)
        bind(arm.pattern, subject, local, types, accept)
        // Bindings from a nested 'is' stay inside that pattern's own guard.
        if (arm.whereClause) checkWhere(arm.whereClause, local)
        checkEffect(arm, local, owner, true)
      }
    }

    if (isChoiceState(edge)) {
      choices.push(edge)
      if (!edge.selector.includes(".")) {
        const incoming = facts.triggers.get(edge)
        const consumers = businessTags(incoming)
        if (edge.args.length) {
          const rule = machine.rulesets.find((r) => r.name === edge.selector)
          // Check the argument against every incoming payload. The outer
          // choice arms keep their existing, event-independent scope.
          const local = new Map(scope)
          if (consumers && incoming) {
            local.set(
              "event",
              [...incoming].flatMap((t) => (t === "lifecycle" ? [] : [eventRecord(t)])),
            )
          }
          values.checkRuleArgument(rule, edge.args, local)
        }
        scope.set(
          "facts",
          incoming && consumers
            ? [...incoming].flatMap((t) => facts.forTrigger(t, consumers))
            : facts.forTrigger("lifecycle"),
        )
      }
      return checkArms(edge.arms, checkChoice(edge, machine, scope.get("ctx")!, types, accept))
    }
    if (isMatchTransitionBody(edge)) {
      const rule = edge.ruleset.ref
      values.checkRuleArgument(rule, edge.args, scope)
      const subject = rule ? selectorResult(rule, types) : ["any"]
      if (rule) checkCoverage(edge, subject, types, accept)
      const consumers = shared ? eventReferences(edge.$container).map((r) => r.$refText) : undefined
      scope.set("facts", facts.forTrigger(event ?? "lifecycle", consumers))
      return checkArms(edge.arms, subject)
    }
    const checkCalls =
      shared ||
      checkOperations ||
      strictTransitions ||
      isCompletionTransition(edge) ||
      (isInvokeBranch(edge) && !!edge.$container.child)
    if (edge.guard) checkGuard(edge.guard, scope, checkCalls)
    if (isInvokeBranch(edge) && edge.selector) {
      const info = { node: edge, property: "selector" } as const
      if (edge.kind !== "onDone")
        accept("error", "Cannot match onError. Only onDone can match event.output.", {
          ...info,
          code: "invalid-invoke-match",
        })
      else if (edge.selector !== "event.output")
        accept("error", "Invoke match selector must be event.output.", {
          ...info,
          code: "invalid-invoke-selector",
        })
      else if (!output)
        accept("error", "Cannot match event.output on a child without an output declaration.", {
          ...info,
          code: "missing-child-output",
        })
      else {
        checkCoverage(edge, output, types, accept)
        checkArms(edge.arms, output)
      }
      return
    }
    checkEffect(edge, scope, owner, checkCalls)
  }

  function checkEffect(edge: Edge, scope: Scope, owner: StateNode, checkCalls: boolean) {
    // 'context' is reserved. A pattern can bind the 'ctx' shorthand.
    const localCtx = scope.get("context")!
    if (!isChoiceArm(edge)) {
      for (const action of edge.actions) checkAction(action, scope, checkCalls)
    }
    const written = new Map<string, ValueType>()
    for (const node of edge.assignments) {
      const field = context.find((f) => f.name === node.name)
      if (!field)
        accept("error", `Unknown context field '${node.name}'.`, {
          node,
          property: "name",
          code: "unknown-context-field",
        })
      if (written.has(node.name))
        accept("error", `Duplicate assignment to '${node.name}'.`, {
          node,
          property: "name",
          code: "duplicate-assignment",
        })
      written.set(node.name, check(node.value, field?.type, scope) ?? ["never"])
    }
    entry.edge(edge, owner, written, (arg, type) => check(arg, type, scope))
    for (const action of edge.actions) {
      for (const node of AstUtils.streamAllContents(action)) {
        if (!isCallOrPathValue(node) || node.isCall || !node.path) continue
        const [root, key] = node.path.split(".")
        if (scope.get(root!) !== localCtx || !key || !written.has(key)) continue
        const hint =
          AstUtils.getContainerOfType(edge, isInvokeBranch)?.kind === "onDone"
            ? "Pass event.output directly or move"
            : "Move"
        accept(
          "warning",
          `'${node.path}' reads the old value before assign. ${hint} the action to the target state's entry to read the new value.`,
          { node, property: "path", code: "action-reads-old-value" },
        )
      }
    }
  }

  function visit(node: AstNode) {
    checkLifecycle(node)
    if (isDirectTransitionBody(node) || isMatchTransitionBody(node)) {
      const refs = eventReferences(node.$container)
      for (const ref of refs) if (ref.ref) checkEdge(node, ref.ref, refs.length > 1)
    } else if (
      isChoiceState(node) ||
      isCompletionTransition(node) ||
      isAfterTransition(node) ||
      isInvokeBranch(node)
    )
      checkEdge(node)
  }

  return { checkChildren, visit, checkCycles: () => checkChoiceCycles(choices, accept) }
}
