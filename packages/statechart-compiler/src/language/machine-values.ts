import { AstUtils, type ValidationAcceptor } from "langium"
import {
  isAssignment,
  isActionCall,
  isGuardCall,
  isInvoke,
  isCompoundState,
  isChoiceArm,
  isChoiceState,
  isCompletionTransition,
  isStateNode,
  type ChoiceState,
  type StateNode,
  isRegion,
  isAfterTransition,
  isDirectTransitionBody,
  isCallOrPathValue,
  isConstructorPattern,
  isContextSection,
  isDataDecl,
  isEventTransition,
  isEventsSection,
  isInternalEventsSection,
  isEmittedSection,
  isLifecycleHook,
  type ActionCall,
  isFieldDecl,
  isFinalState,
  isInputSection,
  isInvokeBranch,
  isLiteralValue,
  isLiteralPattern,
  isMatchArm,
  isNewtypeDecl,
  isNullValue,
  isOutputSection,
  isPositionalPatternArg,
  isRecordPattern,
  isRuleCompareOrMatch,
  type Assignment,
  type CallOrPathValue,
  type Machine,
  type Literal,
  type Pattern,
  type Section,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"
import {
  childInvoke,
  childDiagnostics,
  resolveChildren,
  checkChildInputs,
} from "./child-invokes.js"
import { checkChoice, checkChoiceCycles } from "./choice.js"
import { StateEntry } from "./state-entry.js"
import { collectMachineFacts } from "./facts-utils.js"
import { machineTypes, referencedTypeName } from "./module-symbols.js"
import { literalType, ValueTypes, type ValueType } from "./value-types.js"

type Scope = Map<string, ValueType>

function outerValue(node: CallOrPathValue) {
  while (isCallOrPathValue(node.$container)) node = node.$container
  return node
}

export function isStateArgument(node: CallOrPathValue) {
  const property = outerValue(node).$containerProperty
  return property === "initialArgs" || property === "targetArgs"
}

function bind(
  pattern: Pattern,
  subject: ValueType,
  scope: Scope,
  types: ValueTypes,
  accept?: ValidationAcceptor,
) {
  const bindings = new Set<string>()
  function add(name: string, value: ValueType) {
    if (bindings.has(name))
      accept?.("error", `Duplicate pattern binding '${name}'.`, { node: pattern })
    bindings.add(name)
    scope.set(name, value)
  }
  function checkPattern(node: Pattern | Literal, subject: ValueType, key: string) {
    if (
      accept &&
      !types.accepts(subject, [key]) &&
      !subject.some((atom) => types.accepts([key], [atom]))
    )
      accept("error", `Pattern '${node.$cstNode?.text}' cannot match the selected type.`, { node })
  }
  function visit(pattern: Pattern, subject: ValueType) {
    if (isLiteralPattern(pattern))
      checkPattern(pattern, subject, pattern.value ? literalType(pattern.value) : "null")
    if (isRecordPattern(pattern)) {
      // A record pattern can narrow a mixed union before binding its fields.
      const variants = accept
        ? subject.filter(
            (atom) =>
              atom === "any" ||
              atom === "unknown" ||
              atom === "object" ||
              (typeof atom !== "string" &&
                pattern.fields.every((field) => types.project([atom], [field.name]))),
          )
        : subject
      if (!variants.length)
        accept?.("error", "Record pattern cannot match the selected type.", { node: pattern })
      for (const field of pattern.fields) {
        const value = types.project(variants, [field.name]) ?? ["any"]
        if (field.pattern) visit(field.pattern, value)
        else add(field.name, value)
      }
    } else if (isConstructorPattern(pattern)) {
      const [name, tag] = pattern.name.split(".")
      const decl = types.declarations.get(name!)
      const params = isDataDecl(decl)
        ? decl.variants.find((v) => v.name === tag)?.params
        : undefined
      const primitive = ["number", "string", "boolean"].includes(pattern.name)
      const wrapped = isNewtypeDecl(decl) && pattern.name === name
      if (!primitive && !wrapped && (!params || pattern.name !== `${name}.${tag}`))
        accept?.("error", `Unknown choice pattern '${pattern.name}'.`, { node: pattern })
      else checkPattern(pattern, subject, name!)
      pattern.args.forEach((arg, i) => {
        if (isPositionalPatternArg(arg)) {
          const type = wrapped && i === 0 ? decl.wrappedType : params?.[i]?.type
          if (!type)
            accept?.("error", `Unexpected argument in pattern '${pattern.name}'.`, { node: arg })
          if (type && arg.literal)
            checkPattern(arg.literal, types.resolve(type), literalType(arg.literal))
          if (arg.binding) add(arg.binding, type ? types.resolve(type) : ["any"])
        } else {
          const type =
            wrapped && arg.fieldName === "value"
              ? decl.wrappedType
              : params?.find((p) => p.name === arg.fieldName)?.type
          if (!type) accept?.("error", `Unknown pattern field '${arg.fieldName}'.`, { node: arg })
          visit(arg.pattern, type ? types.resolve(type) : ["any"])
        }
      })
    }
  }
  visit(pattern, subject)
}

// Preserve legacy machines' validation boundary. A machine using any new value
// feature must initialize context before the event and context scopes exist.
export function checksInitializers(machine: Machine): boolean {
  return (
    machine.sections.some(
      (s) =>
        isInputSection(s) ||
        isOutputSection(s) ||
        isInternalEventsSection(s) ||
        isEmittedSection(s),
    ) ||
    AstUtils.streamAllContents(machine).some(
      (n) =>
        (isInvoke(n) && !!n.child) ||
        isAssignment(n) ||
        isChoiceState(n) ||
        isCompletionTransition(n) ||
        (isCompoundState(n) && (n.params.length > 0 || n.refinements.length > 0)),
    )
  )
}

export function checkSignatureSection(section: Section, accept: ValidationAcceptor) {
  const sections = section.$container.sections
  if (isOutputSection(section) && sections.find(isOutputSection) !== section)
    accept("error", "Duplicate output declaration.", { node: section })
  if (!isInputSection(section)) return
  if (sections.find(isInputSection) !== section) {
    accept("error", "Duplicate input section.", { node: section })
    return
  }
  const keys = new Set<string>()
  for (const node of section.fields) {
    if (keys.has(node.name))
      accept("error", `Duplicate input field '${node.name}'.`, { node, property: "name" })
    keys.add(node.name)
  }
}

export function checkMachineValues(machine: Machine, accept: ValidationAcceptor) {
  // Incomplete editor buffers may contain recovery nodes without their value or pattern.
  if (AstUtils.getDocument(machine).parseResult.parserErrors.length) return
  const children = resolveChildren(machine, accept)
  if (children.size) accept = childDiagnostics(children, accept)
  const checkInit = checksInitializers(machine)
  for (const section of machine.sections) checkSignatureSection(section, accept)
  const input = machine.sections.find(isInputSection)
  const output = machine.sections.find(isOutputSection)
  const context = machine.sections.filter(isContextSection).flatMap((section) => section.fields)
  const types = new ValueTypes(new Map(machineTypes(machine).map((d) => [d.name, d])))
  const entry = new StateEntry(context, types, accept)
  const initialValues = new Map<string, ValueType>()
  const staticScope: Scope = new Map()
  const ctx: ValueType = [{ fields: context }]
  const runtime: Scope = new Map([
    ["ctx", ctx],
    ["context", ctx],
  ])
  const init: Scope = new Map()
  if (input) init.set("input", [{ fields: input.fields }])

  if (output && !machine.states.some(isFinalState)) {
    accept("error", "Machine output requires a top-level final state.", { node: output })
  }

  function infer(node: CallOrPathValue, scope: Scope): ValueType | undefined {
    if (!node.path) return
    const [root, ...path] = node.path.split(".")
    const source = scope.get(root!)
    if (source && !node.isCall) {
      const result = types.project(source, path)
      if (!result) accept("error", `Unknown field '${node.path}'.`, { node, property: "path" })
      return result
    }
    const decl = types.declarations.get(root!)
    const variant =
      isDataDecl(decl) && path.length === 1
        ? decl.variants.find((v) => v.name === path[0])
        : undefined
    const params =
      isNewtypeDecl(decl) && !path.length ? [decl.wrappedType] : variant?.params.map((p) => p.type)
    if (!params) {
      const message =
        scope === staticScope
          ? "Initial state arguments must be static values."
          : root === "input"
            ? scope === init && !input
              ? "Declare machine input before reading it."
              : "Machine input is only available in context initializers. Declare parameters on this state to read local input."
            : `Unknown or unavailable value '${node.path}'.`
      accept("error", message, { node, property: "path" })
      return
    }
    if (node.args.length !== params.length || !!node.isCall !== !!params.length) {
      accept("error", `Constructor '${node.path}' expects ${params.length} argument(s).`, { node })
    }
    node.args.forEach((arg, i) => check(arg, params[i], scope))
    return [decl!.name]
  }

  function check(node: ValueExpr, expected: TypeExpr | undefined, scope: Scope) {
    if (!node) return
    const actual = isLiteralValue(node)
      ? [literalType(node.value)]
      : isNullValue(node)
        ? ["null"]
        : infer(node, scope)
    if (actual && expected && !types.accepts(types.resolve(expected), actual)) {
      accept(
        "error",
        `Value '${node.$cstNode?.text}' is not assignable to type '${expected.$cstNode?.text}'.`,
        { node },
      )
    }
    return actual
  }

  function checkInitial(arg: ValueExpr, type?: TypeExpr) {
    check(arg, type, staticScope)
  }

  const subjects = new Map<ChoiceState, ValueType>()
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
  for (const [call, child] of children) {
    const scope = stateScope(call.$container)
    checkChildInputs(call, child, accept, (expr, expected) => check(expr, expected, scope))
  }
  function checkAction(action: ActionCall, scope: Scope) {
    const params = action.action.ref?.params
    action.args.forEach((arg, i) => check(arg, params?.[i]?.type, scope))
  }

  // Hooks can run during startup or timers, so even a field shared by every
  // public and internal event may be absent.
  function hookEvent(): ValueType {
    const payload = new Map<string, ValueType>()
    for (const section of machine.sections) {
      if (!isEventsSection(section) && !isInternalEventsSection(section)) continue
      for (const event of section.events) {
        for (const param of event.params) {
          const values = payload.get(param.name) ?? []
          values.push(...types.resolve(param.type))
          payload.set(param.name, values)
        }
      }
    }
    return [
      {
        fields: [
          { name: "type", type: ["string"] },
          ...Array.from(payload, ([name, type]) => ({ name, type, optional: true })),
        ],
      },
    ]
  }
  let hookPayload: ValueType | undefined

  function checkEdge(edge: Assignment["$container"]) {
    const owner = AstUtils.getContainerOfType(edge, isStateNode)!
    const scope = stateScope(owner)
    const localCtx = scope.get("ctx")!
    const event = AstUtils.getContainerOfType(edge, isEventTransition)?.event.ref
    const fields: { name: string; type: TypeExpr | ValueType }[] = [
      { name: "type", type: [event ? JSON.stringify(event.name) : "string"] },
      ...(event?.params ?? []),
    ]
    if (isInvokeBranch(edge)) {
      const child = children.get(edge.$container)
      const type = child
        ? child.sections.find(isOutputSection)?.type
        : edge.$container.actor?.ref?.returnType
      if (edge.kind === "onDone" && type)
        fields.push({ name: "output", type: types.resolve(type, !child) })
      // A missing/ambiguous child already has a diagnostic. Its output is
      // unresolved, unlike a known machine with no output declaration.
      else if (edge.kind === "onDone" && edge.$container.child && !child)
        fields.push({ name: "output", type: ["any"] })
      if (edge.kind === "onError") fields.push({ name: "error", type: ["unknown"] })
    }
    scope.set("event", [{ fields }])
    if (isMatchArm(edge) || (isChoiceArm(edge) && !edge.$container.selector.includes("."))) {
      const facts = collectMachineFacts(machine).map(({ name, expr }) => ({
        name,
        type: [isRuleCompareOrMatch(expr) && !expr.isMatch && !expr.compOp ? "any" : "boolean"],
      }))
      scope.set("facts", [{ fields: facts }])
    }
    if (isMatchArm(edge)) {
      const type = edge.$container.ruleset.ref?.returnType
      bind(edge.pattern, type ? types.resolve(type) : ["any"], scope, types)
    }
    if (isChoiceArm(edge)) bind(edge.pattern, subjects.get(edge.$container)!, scope, types, accept)
    if (isCompletionTransition(edge) || (isInvokeBranch(edge) && edge.$container.child)) {
      if (edge.guard) {
        const params = edge.guard.guard.ref?.params
        edge.guard.args.forEach((arg, i) => check(arg, params?.[i]?.type, scope))
      }
      for (const action of edge.actions) checkAction(action, scope)
    } else if (!isChoiceArm(edge)) {
      for (const action of edge.actions) if (action.kind) checkAction(action, scope)
    }
    const written = new Map<string, ValueType>()
    for (const node of edge.assignments) {
      const field = context.find((f) => f.name === node.name)
      if (!field)
        accept("error", `Unknown context field '${node.name}'.`, { node, property: "name" })
      if (written.has(node.name))
        accept("error", `Duplicate assignment to '${node.name}'.`, { node, property: "name" })
      written.set(node.name, check(node.value, field?.type, scope) ?? ["never"])
    }
    entry.edge(edge, owner, written, (arg, type) => check(arg, type, scope))
    for (const action of edge.actions) {
      for (const node of AstUtils.streamAllContents(action)) {
        if (!isCallOrPathValue(node) || node.isCall || !node.path) continue
        const [root, key] = node.path.split(".")
        if (scope.get(root!) !== localCtx || !key || !written.has(key)) continue
        const hint =
          isInvokeBranch(edge) && edge.kind === "onDone"
            ? "Pass event.output directly or move"
            : "Move"
        accept(
          "warning",
          `'${node.path}' reads the old value before assign. ${hint} the action to the target state's entry to read the new value.`,
          { node, property: "path" },
        )
      }
    }
  }

  entry.initialArgs(machine, checkInitial)
  for (const node of AstUtils.streamAllContents(machine)) {
    if (isChoiceState(node))
      subjects.set(node, checkChoice(node, machine, contextOf(node), types, accept))
    if (isCompoundState(node)) entry.declaration(node)
    if (isActionCall(node) && node.kind && isLifecycleHook(node.$container)) {
      const scope = stateScope(node.$container.$container)
      scope.set("event", (hookPayload ??= hookEvent()))
      checkAction(node, scope)
    }
    if (isCompoundState(node) || isRegion(node)) entry.initialArgs(node, checkInitial)
    if (
      isDirectTransitionBody(node) ||
      isMatchArm(node) ||
      isChoiceArm(node) ||
      isCompletionTransition(node) ||
      isAfterTransition(node) ||
      isInvokeBranch(node)
    )
      checkEdge(node)
    if (isFinalState(node)) {
      if (node.output) {
        if (node.$container !== machine)
          accept("error", "Only top-level final states can return output.", {
            node,
            property: "output",
          })
        else if (!output)
          accept("error", "Final output requires a machine output declaration.", {
            node,
            property: "output",
          })
        else check(node.output, output.type, runtime)
      } else if (output && node.$container === machine) {
        accept("error", `Final state '${node.name}' must provide output.`, {
          node,
          property: "name",
        })
      }
    }
    if (isFieldDecl(node) && node.defaultValue && checkInit)
      initialValues.set(node.name, check(node.defaultValue, node.type, init) ?? ["never"])
    if (
      isCallOrPathValue(node) &&
      !node.isCall &&
      (node.path === "input" || node.path?.startsWith("input.")) &&
      referencedTypeName(node) === "input" &&
      !childInvoke(node) &&
      !AstUtils.getContainerOfType(node, isCompletionTransition)
    ) {
      if (AstUtils.getContainerOfType(node, isFieldDecl)) {
        if (!checkInit)
          accept("error", "Declare machine input before reading it.", { node, property: "path" })
      } else {
        // Assignments, target arguments, initials and final outputs are checked
        // with their enclosing expression. Other reads occur in calls or rules.
        const arg = outerValue(node)
        const call = arg.$container
        if (isActionCall(call) && call.kind) continue
        if (isActionCall(call) || isGuardCall(call) || isInvoke(call)) {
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
    }
  }
  checkChoiceCycles([...subjects.keys()], accept)
  entry.start(machine, initialValues)
}
