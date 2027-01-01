import { eventReferences } from "../language/event-references.js"
import { rulesetReturnType } from "../language/ruleset-result.js"
import { groupValue, normalizeNumber, unwrapRule } from "../language/numeric.js"
import { optionalArgument } from "../language/optional-events.js"
import { bindingName, patternName } from "../language/constructors.js"
import { AstUtils, type AstNode } from "langium"
import * as AST from "../language/generated/ast.js"
import { businessArgument, domainNames } from "../language/event-domains.js"
import { ensureRuleResults } from "../language/machine-values.js"
import { choiceTriggers } from "../language/choice.js"
import { collectMachineFacts, sortFactsTopologically } from "../language/facts-utils.js"
import { hasModuleValidation } from "../language/workspace/validation.js"
import {
  getModuleSymbols,
  machineTypes,
  resolveCall,
  resolvePatternBinding,
  usedBuiltins,
} from "../language/module-symbols.js"
import { collectQualifiedStates } from "../language/statechart-scope.js"
import { isNamedDelay, parseDurationToMs } from "../language/duration.js"
import type {
  ModuleIR,
  RuleInputIR,
  MachineIR,
  SourceSpan,
  SignatureIR,
  TypeIR,
  TypeDeclIR,
  ParamIR,
  ValueIR,
  PatternIR,
  RuleExprIR,
  CallIR,
  GuardIR,
  StateIR,
  TransitionIR,
  InvokeIR,
  InvokeBranchIR,
  MatchArmIR,
  EdgeIR,
} from "./model.js"

/** Lower the entire validated module containing this model. */
export function compileModuleIR(model: AST.Model): ModuleIR {
  const { models, declarations, machines, services } = getModuleSymbols(model)
  for (const member of models) {
    const doc = AstUtils.getDocument(member)
    if (
      !hasModuleValidation(doc) ||
      doc.parseResult.value !== member ||
      doc.diagnostics?.some((d) => d.severity === 1)
    ) {
      throw new Error(`Expected a validated module without errors: ${doc.uri.toString()}`)
    }
  }
  const builtins = usedBuiltins(declarations, machines)
  return {
    ...(builtins.length && { builtins }),
    ...(services.length && { services: services.map(named) }),
    types: declarations.map(declaration),
    machines: machines.map((node) => machineIR(node)),
  }
}

// An in-process consumer can reuse the live expression evaluator without
// embedding ASTs in the portable IR. Keep links local to a single lowering.
export interface ControlSources {
  values: Map<ValueIR, AST.ValueExpr>
  arms: Map<MatchArmIR, AST.MatchArm | AST.ChoiceArm>
  typedCalls: (AST.ActionCall | AST.Invoke)[]
}

// A single-file output has one public namespace, including its local ADTs.
// Do not lower unrelated sibling machines when compiling one selected file.
export function compileMachineIR(
  machine: AST.Machine,
  model?: AST.Model,
  sources?: ControlSources,
): ModuleIR {
  ensureRuleResults(machine)
  const { services } = getModuleSymbols(model ?? machine.$container)
  const declarations = machineTypes(machine, model)
  const builtins = usedBuiltins(declarations, [machine])
  // Keep local aliases in scope together so flattening cannot publish a private error.
  const scoped = machine.typeDecls.some((d) => d.$type === "ErrorDecl")
  return {
    ...(builtins.length && { builtins }),
    ...(services.length && { services: services.map(named) }),
    types: declarations.filter((d) => !scoped || d.$container !== machine).map(declaration),
    machines: [machineIR(machine, scoped ? undefined : [], sources)],
  }
}

function source(node: AstNode): SourceSpan {
  const cst = node.$cstNode
  if (!cst) throw new Error(`Missing source for ${node.$type}`)
  return {
    uri: AstUtils.getDocument(node).uri.toString(),
    start: cst.offset,
    end: cst.end,
    line: cst.range.start.line + 1,
  }
}

function named(node: AstNode & { name: string }) {
  return { name: node.name, source: source(node) }
}

function param(node: AST.Param | AST.FieldDecl | AST.RecordField): ParamIR {
  return { ...named(node), type: typeIR(node.type) }
}

export function signature(
  node:
    | AST.EventDecl
    | AST.ActionDecl
    | AST.GuardDecl
    | AST.PredicateDecl
    | AST.ActorDecl
    | AST.VariantDecl,
): SignatureIR {
  return { ...named(node), params: node.params.map(param) }
}

function requirements(slot: AST.ActorDecl | AST.ActionDecl) {
  return slot.requirements.length ? { requirements: [...slot.requirements] } : {}
}

export function declaration(node: AST.TopLevelDecl): TypeDeclIR {
  switch (node.$type) {
    case "ErrorDecl":
      return { ...named(node), kind: "error", params: node.params.map(param) }
    case "DataDecl":
      return { ...named(node), kind: "data", variants: node.variants.map(signature) }
    case "NewtypeDecl":
      return { ...named(node), kind: "newtype", type: typeIR(node.wrappedType) }
    case "TypeAliasDecl":
      return { ...named(node), kind: "type", type: typeIR(node.typeExpr) }
  }
}

export function typeIR(node: AST.TypeExpr): TypeIR {
  const members = node.members.map((member) => {
    let type = primary(member.base)
    for (const _ of member.arrayDims) type = { kind: "array", element: type }
    return type
  })
  return members.length === 1 ? members[0]! : { kind: "union", members }
}

function primary(node: AST.PrimaryType): TypeIR {
  switch (node.$type) {
    case "NamedTypeRef":
      return { kind: "named", name: node.name, args: node.typeArgs.map(typeIR) }
    case "ParenType":
      return typeIR(node.inner)
    case "RecordType":
      return {
        kind: "record",
        fields: node.fields.map((f) => ({ ...param(f), optional: f.optional })),
      }
    case "LiteralType":
      return literal(node.value)
  }
}

function finite(node: AST.NumberLiteral | AST.AfterTransition, value: number): number {
  if (!Number.isFinite(value)) {
    const { uri, line } = source(node)
    const kind = node.$type === "NumberLiteral" ? "number" : "duration"
    throw new Error(`Non-finite ${kind} at ${uri}:${line}`)
  }
  return normalizeNumber(value)
}

function literal(node?: AST.Literal): Extract<ValueIR, { kind: "literal" }> {
  switch (node?.$type) {
    case "NumberLiteral":
      return { kind: "literal", value: finite(node, node.negative ? -node.value : node.value) }
    case "StringLiteral":
      return { kind: "literal", value: node.value }
    case "BooleanLiteral":
      return { kind: "literal", value: node.value === "true" }
    case undefined:
      return { kind: "literal", value: null }
  }
}

function value(node: AST.ValueExpr): ValueIR {
  switch (node.$type) {
    case "Group": {
      const nested = groupValue(node)
      if (!nested) throw new Error("Expected a value inside parentheses")
      // Arithmetic already checks its own result. A grouped scalar path
      // also has a numeric contract, even without a surrounding operator.
      const inner = value(nested)
      return inner.kind === "path" ? { ...inner, numericGroup: source(node) } : inner
    }
    case "Negated":
      return { kind: "negated", operand: value(node.operand), source: source(node) }
    case "Arithmetic":
      return {
        kind: "arithmetic",
        left: value(node.left),
        op: node.op,
        right: value(node.right),
        source: source(node),
      }
    case "LiteralValue":
      return literal(node.value)
    case "NullValue":
      return literal()
    case "CallOrPathValue": {
      if (node.isCall)
        return {
          kind: resolveCall(node)?.kind === "predicate" ? "predicate" : "call",
          path: node.path,
          args: node.args.map(value),
        }
      const path = node.path
      // A legacy host slot can accept undefined when its source field
      // is declared on a sibling event only. Keep normal typed reads direct.
      if (
        path.startsWith("event.") &&
        path !== "event.type" &&
        !resolvePatternBinding(node, "event")
      ) {
        const edge = AstUtils.getContainerOfType(node, AST.isEventTransition)
        const event = edge && !edge.additionalEvents.length ? edge.event.ref : undefined
        if (event && !event.params.some((p) => p.name === path.split(".")[1]))
          return { kind: "path", path, absentOnTrigger: true }
      }
      return { kind: "path", path }
    }
  }
}

function pattern(node: AST.Pattern): PatternIR {
  switch (node.$type) {
    case "WildcardPattern":
      return { kind: "wildcard" }
    case "LiteralPattern":
      return literal(node.value)
    case "RecordPattern":
      return {
        kind: "record",
        fields: node.fields.map((f) => ({
          name: f.name,
          pattern: f.pattern ? pattern(f.pattern) : { kind: "binding", name: f.name },
        })),
      }
    case "ConstructorPattern": {
      const name = bindingName(node)
      if (name) return { kind: "binding", name }
      return {
        kind: "constructor",
        name: patternName(node),
        args: node.args.map((a) =>
          a.$type === "NamedPatternArg"
            ? { field: a.fieldName, pattern: pattern(a.pattern) }
            : { pattern: pattern(a.pattern) },
        ),
      }
    }
  }
}

function rule(expression: AST.RuleExpr): RuleExprIR {
  const node = unwrapRule(expression)
  switch (node.$type) {
    case "RuleBinaryExpr":
      return { kind: node.op, left: rule(node.left), right: rule(node.right) }
    case "RuleUnaryNot":
      return { kind: "not", operand: rule(node.operand) }
    case "RuleCompareOrMatch": {
      const subject = value(node.subject)
      if (node.pattern)
        return {
          kind: "is",
          subject,
          pattern: pattern(node.pattern),
          ...(node.whereClause && { where: rule(node.whereClause) }),
        }
      if (node.compOp && node.right)
        return { kind: "compare", subject, op: node.compOp, right: value(node.right) }
      return { kind: "value", subject }
    }
  }
}

function initialState(node: AST.Machine | AST.CompoundState | AST.Region, lower: typeof value) {
  return {
    ...(node.initial && { initial: node.initial.$refText }),
    ...(node.initialArgs.length > 0 && { initialArgs: node.initialArgs.map(lower) }),
  }
}

function ruleDomain(domain?: AST.EventDomain) {
  return domain
    ? { eventDomain: domainNames(domain)!, ...(domain.wrapper && { optionalEvent: true as const }) }
    : {}
}

function armTest(arm: AST.RuleArm): { condition?: RuleExprIR } {
  if (arm.eventPattern)
    return {
      condition: {
        kind: "is",
        subject: { kind: "path", path: "event" },
        pattern: pattern(arm.eventPattern),
        ...(arm.whereClause && { where: rule(arm.whereClause) }),
      },
    }
  return arm.condition ? { condition: rule(arm.condition) } : {}
}

function machineIR(
  node: AST.Machine,
  types = node.typeDecls.map(declaration),
  sources?: ControlSources,
): MachineIR {
  const lower = sources
    ? (expr: AST.ValueExpr) => {
        const ir = value(expr)
        sources.values.set(ir, expr)
        return ir
      }
    : value
  const facts = sortFactsTopologically(collectMachineFacts(node)).ordered
  const machine: MachineIR = {
    ...named(node),
    types,
    context: [],
    events: [],
    slots: [],
    predicates: node.predicates.map((p) => ({ ...signature(p), body: rule(p.body) })),
    facts: facts.map((f) => ({
      ...named(f),
      ...ruleDomain(f.$container.domain),
      expr: rule(f.expr),
    })),
    rulesets: node.rulesets.map((rs) => ({
      ...ruleDomain(rs.domain),
      ...(rs.parameter && { parameter: param(rs.parameter) }),
      ...named(rs),
      strategy: rs.strategy ?? "first",
      returnType: typeIR(rulesetReturnType(rs)),
      arms: rs.arms.map((a) => ({
        source: source(a),
        ...armTest(a),
        // Only count omits the result. Share the unit contribution with both emitters.
        result: rs.strategy === "count" ? { kind: "literal", value: 1 } : value(a.result!),
      })),
    })),
    ...initialState(node, lower),
    states: states(node, lower, sources),
  }
  for (const section of node.sections) {
    switch (section.$type) {
      case "InputSection":
        machine.input = section.fields.map(param)
        break
      case "OutputSection":
        machine.output = typeIR(section.type)
        break
      case "ContextSection":
        for (const f of section.fields)
          machine.context.push({
            ...param(f),
            ...(f.defaultValue && { defaultValue: lower(f.defaultValue) }),
          })
        break
      case "EventsSection":
        machine.events.push(...section.events.map(signature))
        break
      case "InternalEventsSection":
        ;(machine.internalEvents ??= []).push(...section.events.map(signature))
        break
      case "EmittedSection":
        ;(machine.emitted ??= []).push(...section.events.map(signature))
        break
      case "ActionsSection":
        for (const a of section.actions)
          machine.slots.push({ ...signature(a), kind: "action", ...requirements(a) })
        break
      case "GuardsSection":
        for (const g of section.guards)
          machine.slots.push({
            ...signature(g),
            kind: "guard",
            ...(g.body && { defaultBody: rule(g.body) }),
          })
        break
      case "DelaysSection":
        for (const delay of section.delays)
          machine.slots.push({ ...named(delay), kind: "delay", params: [] })
        break
      case "ActorsSection":
        for (const a of section.actors)
          machine.slots.push({
            ...signature(a),
            kind: "actor",
            returnType: typeIR(a.returnType),
            ...(a.failure && { failure: typeIR(a.failure) }),
            ...requirements(a),
          })
        break
    }
  }
  return machine
}

function call(node: AST.ActionCall, lower: typeof value): CallIR {
  return {
    name: node.action.$refText,
    ...(node.kind && { kind: node.kind }),
    args: node.args.map(lower),
    source: source(node),
  }
}

function ruleArgument(
  rule: AST.RulesetDecl | undefined,
  args: AST.ValueExpr[],
  lower: typeof value,
): RuleInputIR {
  const arg = businessArgument(rule, args)
  return {
    ...(rule?.domain?.wrapper && { optionalInput: optionalArgument(args[0])! }),
    ...(arg && { argument: lower(arg) }),
  }
}

function guard(node: AST.Guard, lower: typeof value): GuardIR {
  switch (node.$type) {
    case "RulesetGuard":
      return {
        kind: "ruleset",
        name: node.ruleset.$refText,
        source: source(node),
        ...ruleArgument(node.ruleset.ref, node.args, lower),
      }
    case "PureGuardCall": {
      const target = resolveCall(node)
      const args = node.args.map(lower)
      if (target?.kind === "predicate")
        return { kind: "predicate", path: node.path, args, source: source(node) }
      if (target?.kind === "builtin") {
        const [field, literal] = args
        if (target.spec.op === "literalEq" && field?.kind === "path" && literal?.kind === "literal")
          return { kind: target.spec.op, field, literal, source: source(node) }
      }
      throw new Error(`Expected a validated guard predicate '${node.path}'.`)
    }
    case "GuardCall":
      return { name: node.guard.$refText, args: node.args.map(lower), source: source(node) }
    case "GuardUnaryNot":
      return { kind: "not", operand: guard(node.operand, lower), source: source(node) }
    case "GuardGroup":
      return { kind: "group", operand: guard(node.operand, lower), source: source(node) }
    case "GuardBinaryExpr":
      return {
        kind: node.op,
        left: guard(node.left, lower),
        right: guard(node.right, lower),
        source: source(node),
      }
  }
}

function states(machine: AST.Machine, lower: typeof value, sources?: ControlSources): StateIR[] {
  const paths = new Map(collectQualifiedStates(machine).map(([path, state]) => [state, path]))
  let triggers: ReturnType<typeof choiceTriggers> | undefined

  function readsArmFacts(node: AST.ChoiceState | AST.MatchTransitionBody) {
    return AstUtils.streamAllContents(node).some(
      (n) =>
        AST.isCallOrPathValue(n) &&
        !n.isCall &&
        (n.path === "facts" || n.path.startsWith("facts.")) &&
        !resolvePatternBinding(n, "facts"),
    )
  }

  function projectedTriggers(node: AST.ChoiceState) {
    if (node.selector.startsWith("ctx.") || (!node.args.length && !machine.factsSections.length))
      return {}
    const readsFacts = readsArmFacts(node)
    if (!readsFacts && !node.args.length) return {}
    const incoming = (triggers ??= choiceTriggers(machine)).get(node)
    if (!incoming?.size) return {}
    const events = [...incoming].flatMap((t) => (t === "lifecycle" ? [] : [t.name]))
    return {
      triggers: { events, lifecycle: incoming.has("lifecycle") },
      ...(readsFacts && { readsFacts: true }),
    }
  }

  function resolveTarget(ref: AST.HistoryState["target"]): string {
    const target = ref.ref && paths.get(ref.ref)
    if (!target) throw new Error(`Unresolved target ${ref.$refText}`)
    return target
  }

  function edge(
    node:
      | AST.DirectTransitionBody
      | AST.AfterTransition
      | AST.MatchArm
      | AST.InvokeBranch
      | AST.ChoiceArm
      | AST.CompletionTransition,
  ): EdgeIR {
    return {
      source: source(node),
      ...(node.target && { target: resolveTarget(node.target) }),
      ...("reenter" in node && node.reenter && { reenter: true }),
      ...(node.targetArgs.length > 0 && { targetArgs: node.targetArgs.map(lower) }),
      ...(node.assignments.length > 0 && {
        assignments: node.assignments.map((a) => ({ ...named(a), value: lower(a.value) })),
      }),
      actions: node.actions.map((a) => call(a, lower)),
      ...("guard" in node && node.guard && { guard: guard(node.guard, lower) }),
    }
  }

  function arm(node: AST.MatchArm | AST.ChoiceArm): MatchArmIR {
    const ir = {
      ...edge(node),
      pattern: pattern(node.pattern),
      ...(node.whereClause && { where: rule(node.whereClause) }),
    }
    sources?.arms.set(ir, node)
    return ir
  }

  function transition(node: AST.Transition): TransitionIR[] {
    if (node.$type === "AfterTransition")
      return [
        {
          ...edge(node),
          kind: node.timeout ? "timeout" : "after",
          ...(isNamedDelay(node.delay)
            ? { delay: node.delay }
            : { delayMs: finite(node, parseDurationToMs(node.delay)) }),
        },
      ]
    // Expand here, before handlers are grouped. Every consumer retains the
    // actual trigger, including internal events and per-trigger fact types.
    const body = node.body
    const location = source(node)
    const events = eventReferences(node).map((r) => r.$refText)
    const projectsFacts = body.$type === "MatchTransitionBody" && readsArmFacts(body)
    return events.map((event): TransitionIR =>
      body.$type === "DirectTransitionBody"
        ? { ...edge(body), source: location, kind: "event", event }
        : {
            source: location,
            kind: "match",
            event,
            ruleset: body.ruleset.$refText,
            ...ruleArgument(body.ruleset.ref, body.args, lower),
            ...(projectsFacts && { factDomain: events }),
            arms: body.arms.map(arm),
          },
    )
  }

  function branch(node: AST.InvokeBranch): InvokeBranchIR {
    if (!node.selector) return { ...edge(node), kind: node.kind }
    if (node.kind !== "onDone" || node.selector !== "event.output")
      throw new Error("Expected an invoke success match on event.output")
    return {
      ...edge(node),
      kind: node.kind,
      match: { selector: node.selector, arms: node.arms.map(arm) },
    }
  }

  function invoke(node: AST.Invoke): InvokeIR {
    const base = {
      source: source(node),
      branches: node.branches.map(branch),
    }
    if (node.actor) return { ...base, actor: node.actor.$refText, args: node.args.map(lower) }
    if (!node.child || !node.alias) throw new Error("Missing child machine or alias")
    return {
      ...base,
      child: node.child,
      alias: node.alias,
      inputs: node.inputs.map((input) => ({ ...named(input), value: lower(input.value) })),
    }
  }

  function visit(node: AST.StateNode | AST.Region): StateIR {
    const base = {
      ...named(node),
      children: [],
      entry: [],
      exit: [],
      transitions: [],
      invokes: [],
      ...("tags" in node && node.tags.length && { tags: [...node.tags] }),
      ...("initialArgs" in node && initialState(node, lower)),
      ...("completions" in node &&
        node.completions.length > 0 && { onDone: node.completions.map(edge) }),
    }
    switch (node.$type) {
      case "HistoryState":
        return {
          ...base,
          kind: "history",
          history: { mode: node.mode, target: resolveTarget(node.target) },
        }
      case "ChoiceState":
        return {
          ...base,
          kind: "choice",
          choice: {
            selector: node.selector,
            ...ruleArgument(
              machine.rulesets.find((r) => r.name === node.selector),
              node.args,
              lower,
            ),
            arms: node.arms.map(arm),
            ...projectedTriggers(node),
          },
        }
      case "FinalState":
        return { ...base, kind: "final", ...(node.output && { output: lower(node.output) }) }
      case "ParallelState":
        return { ...base, kind: "parallel", children: node.regions.map(visit) }
      case "Region":
        return { ...base, kind: "region", children: node.children.map(visit) }
      case "CompoundState": {
        const state: StateIR = {
          ...base,
          kind: "state",
          ...(node.params.length > 0 && { params: node.params.map(param) }),
          ...(node.refinements.length > 0 && { refinements: node.refinements.map(param) }),
          children: node.children.map(visit),
          transitions: node.transitions.flatMap(transition),
          invokes: node.invokes.map(invoke),
        }
        const concrete = state.children.filter((child) => child.kind !== "history")
        if (!state.initial && concrete.length === 1) state.initial = concrete[0]!.name
        sources?.typedCalls.push(...node.invokes)
        for (const hook of node.entryExit) {
          sources?.typedCalls.push(...hook.actions)
          state[hook.kind].push(...hook.actions.map((a) => call(a, lower)))
        }
        return state
      }
    }
  }
  return machine.states.map(visit)
}
