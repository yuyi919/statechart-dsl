import { AstUtils, type AstNode } from "langium"
import {
  isActionCall,
  isAssignment,
  isCompletionTransition,
  isCompoundState,
  isFactDecl,
  isFieldDecl,
  isFinalState,
  isGuardCall,
  isInvoke,
  isOutputSection,
  isRegion,
  isRuleArm,
  type CallOrPathValue,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"
import { childInvoke } from "./child-invokes.js"
import type { StateEntry } from "./state-entry.js"
import { isConditionDeclaration, referencedTypeName } from "./module-symbols.js"
import type { ValueType } from "./value-types.js"
import type { ValidationPolicy } from "./machine-analysis.js"
import { isRoutingValue, isStateArgument, outerValue, type ValueChecks } from "./value-scope.js"

export function createInitialChecks(
  values: ValueChecks,
  policy: ValidationPolicy,
  entry: StateEntry,
) {
  const { machine, runtime, check, init, staticScope, accept } = values
  const { checkInit, usesCheckedValues } = policy
  const output = machine.sections.find(isOutputSection)
  if (output && !machine.states.some(isFinalState)) {
    accept("error", "Machine output requires a top-level final state.", {
      node: output,
      code: "output-without-final",
    })
  }
  const initialValues = new Map<string, ValueType>()

  function checkInitial(arg: ValueExpr, type?: TypeExpr) {
    check(arg, type, staticScope)
  }

  function visit(node: AstNode) {
    if (isCompoundState(node)) entry.declaration(node)
    if (isCompoundState(node) || isRegion(node)) entry.initialArgs(node, checkInitial)
    if (isFinalState(node)) {
      if (node.output) {
        if (node.$container !== machine)
          accept("error", "Only top-level final states can return output.", {
            node,
            property: "output",
            code: "nested-final-output",
          })
        else if (!output)
          accept("error", "Final output requires a machine output declaration.", {
            node,
            property: "output",
            code: "undeclared-output",
          })
        else check(node.output, output.type, runtime)
      } else if (output && node.$container === machine) {
        accept("error", `Final state '${node.name}' must provide output.`, {
          node,
          property: "name",
          code: "missing-final-output",
        })
      }
    }
    if (
      isFieldDecl(node) &&
      node.defaultValue &&
      (checkInit || usesCheckedValues(node.defaultValue))
    )
      initialValues.set(node.name, check(node.defaultValue, node.type, init) ?? ["never"])
  }

  return {
    checkRootArguments: () => entry.initialArgs(machine, checkInitial),
    visit,
    checkStartup: () => entry.start(machine, initialValues),
  }
}

// Older calls perform a separate direct state input check. A child, routed
// arm or full call already validates this read in its own scope.
export function checkInputRead(
  node: CallOrPathValue,
  values: ValueChecks,
  policy: ValidationPolicy,
) {
  const { runtime, check, infer, accept } = values
  const { checkOperations, checkInit, strictTransitions, usesCheckedValues } = policy
  if (
    node.isCall ||
    !(node.path === "input" || node.path?.startsWith("input.")) ||
    referencedTypeName(node) !== "input" ||
    AstUtils.hasContainerOfType(
      node,
      (owner) =>
        isRuleArm(owner) ||
        isConditionDeclaration(owner) ||
        isFactDecl(owner) ||
        isCompletionTransition(owner),
    ) ||
    childInvoke(node) ||
    isRoutingValue(node, strictTransitions)
  )
    return
  if (AstUtils.hasContainerOfType(node, isFieldDecl)) {
    if (!checkInit)
      accept("error", "Declare machine input before reading it.", {
        node,
        property: "path",
        code: "undeclared-input",
      })
    return
  }
  // Assignments, target arguments, initials and final outputs are checked
  // with their enclosing expression. Other reads occur in calls or rules.
  const arg = outerValue(node)
  const call = arg.$container
  if (isActionCall(call) || isGuardCall(call) || isInvoke(call)) {
    if (
      (isActionCall(call) && call.kind) ||
      (isGuardCall(call) && call.guard.ref?.body) ||
      checkOperations ||
      usesCheckedValues(call)
    )
      return
    const owner = AstUtils.getContainerOfType(call, isCompoundState)
    const scope = new Map(runtime)
    if (owner?.params.length) scope.set("input", [{ fields: owner.params }])
    const decl = isActionCall(call)
      ? call.action.ref
      : isGuardCall(call)
        ? call.guard.ref
        : call.actor?.ref
    check(node, node === arg ? decl?.params[arg.$containerIndex!]?.type : undefined, scope)
  } else if (!isStateArgument(arg) && !isAssignment(call) && !isFinalState(call)) {
    infer(node, runtime)
  }
}
