import { AstUtils, type AstNode, type ValidationAcceptor, type ValidationRegistry } from "langium"
import {
  isAfterTransition,
  isAssignment,
  isCallOrPathValue,
  isChoiceArm,
  isChoiceState,
  isCompletionTransition,
  isCompoundState,
  isEmittedSection,
  isErrorDecl,
  isGuard,
  isGuardCall,
  isGuardDecl,
  isInputSection,
  isInternalEventsSection,
  isInvoke,
  isInvokeBranch,
  isMatchArm,
  isOutputSection,
  isRulesetGuard,
  type AfterTransition,
  type CallOrPathValue,
  type Invoke,
  type Machine,
  type RulesetGuard,
  type TopLevelDecl,
} from "./generated/ast.js"
import { referencedBuiltin, usedBuiltins, resolveCall } from "./module-symbols.js"
import { isNumericExpression } from "./numeric-validation.js"

export type MachineAnalysis = ReturnType<typeof analyzeMachine>

// Only Langium's document hooks define a pass. Each concurrent validation
// gets its own acceptor. Cancellation can skip the final hook, hence weak keys.
const passes = new WeakMap<ValidationAcceptor, Map<Machine, MachineAnalysis>>()

export function registerMachineAnalysis(registry: ValidationRegistry) {
  registry.registerBeforeDocument((_, accept) => {
    passes.set(accept, new Map())
  })
  registry.registerAfterDocument((_, accept) => {
    passes.delete(accept)
  })
}

export function machineAnalysis(machine: Machine, accept: ValidationAcceptor): MachineAnalysis {
  const pass = passes.get(accept)
  // Public validator methods may reuse an acceptor across edits.
  const cached = pass?.get(machine)
  if (cached) return cached
  const result = analyzeMachine(machine)
  pass?.set(machine, result)
  return result
}

function analyzeMachine(machine: Machine) {
  const nodes: AstNode[] = []
  const eventPaths: CallOrPathValue[] = []
  const guards: RulesetGuard[] = []
  const delays: AfterTransition[] = []
  const children: Invoke[] = []
  const checkedValues = new Set<AstNode>()
  let hasBuiltin = false
  let armConditions = false
  let strictTransitions = false
  let initializers = machine.sections.some(
    (s) =>
      isInputSection(s) || isOutputSection(s) || isInternalEventsSection(s) || isEmittedSection(s),
  )
  for (const node of AstUtils.streamAllContents(machine)) {
    nodes.push(node)
    if (isCallOrPathValue(node) && node.path?.startsWith("event.")) eventPaths.push(node)
    if (isAfterTransition(node)) delays.push(node)
    if (isInvoke(node) && node.child) children.push(node)
    if (isRulesetGuard(node)) guards.push(node)
    const call = isCallOrPathValue(node) && node.isCall ? resolveCall(node) : undefined
    if (isNumericExpression(node) || (call && call.kind !== "constructor")) {
      // Numeric expressions and predicates enable only the containing slot, including the
      // original guard group or invoke subtree, never unrelated siblings.
      for (
        let parent: AstNode | undefined = node;
        parent && !checkedValues.has(parent);
        parent = parent.$container
      ) {
        checkedValues.add(parent)
        if (parent === machine) break
      }
    }
    // A default body is checked locally. A constructor there must not tighten
    // unrelated legacy call sites. Types in the guard signature still count.
    hasBuiltin ||=
      !!referencedBuiltin(node) &&
      !AstUtils.hasContainerOfType(
        node,
        (n) => isGuardDecl(n.$container) && n.$container.body === n,
      )
    strictTransitions ||= isGuard(node) && !isGuardCall(node)
    armConditions ||=
      (isInvokeBranch(node) && !!node.selector) ||
      ((isMatchArm(node) || isChoiceArm(node)) && !!node.whereClause)
    initializers ||=
      isAssignment(node) ||
      isChoiceState(node) ||
      isCompletionTransition(node) ||
      (isCompoundState(node) && (node.params.length > 0 || node.refinements.length > 0))
  }
  return {
    nodes,
    eventPaths,
    guards,
    delays,
    children,
    checkedValues,
    hasBuiltin,
    armConditions,
    strictTransitions,
    initializers: initializers || children.length > 0 || armConditions,
  }
}

// ADR 0012 and DRAFT-12: a composite guard affects transition calls only.
// The legacy event-field check uses the syntactic initializer flag alone.
export function validationPolicy(analysis: MachineAnalysis, declarations: readonly TopLevelDecl[]) {
  const checkOperations =
    analysis.hasBuiltin ||
    analysis.armConditions ||
    declarations.some(isErrorDecl) ||
    usedBuiltins(declarations, []).length > 0
  return {
    checkOperations,
    checkInit: checkOperations || analysis.initializers,
    strictTransitions: analysis.strictTransitions,
    usesCheckedValues: (node: AstNode) => analysis.checkedValues.has(node),
  }
}

export type ValidationPolicy = ReturnType<typeof validationPolicy>
