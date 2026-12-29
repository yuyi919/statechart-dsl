import { eventContract } from "./event-domains.js"
import { choiceTriggers } from "./choice.js"
import { eventReferences } from "./event-references.js"
import { eventRecord } from "./fact-types.js"
import { AstUtils, type AstNode, type LeafCstNode, type NamedAstNode } from "langium"
import { builtinVariant } from "./builtin-adt.js"
import { bindingName, patternName, resolveConstructor } from "./constructors.js"
import { collectMachineFacts, sortFactsTopologically } from "./facts-utils.js"
import {
  isAssignment,
  isCallOrPathValue,
  isChoiceArm,
  isChoiceState,
  isCompoundState,
  isConstructorPattern,
  isContextSection,
  isDataDecl,
  isEventsSection,
  isEventTransition,
  isFactDecl,
  isFactsSection,
  isFieldDecl,
  isGuardDecl,
  isInputSection,
  isInternalEventsSection,
  isInvokeBranch,
  isLiteralPattern,
  isLiteralValue,
  isMachine,
  isMatchArm,
  isNamedPatternArg,
  isOutputSection,
  isParam,
  isPureGuardCall,
  isPatternArg,
  isNamedTypeRef,
  isRecordPatternField,
  isRuleArm,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isStateNode,
  isStringLiteral,
  type ChoiceState,
  type ConstructorPattern,
  type Invoke,
  type InvokeBranch,
  type Machine,
  type MatchTransitionBody,
  type Pattern,
  type PatternArg,
  type RecordPatternField,
  type RuleCompareOrMatch,
  type RuleExpr,
} from "./generated/ast.js"
import {
  getModuleSymbols,
  machineTypes,
  resolvePatternBinding,
  lexicalParameter,
  resolveCall,
} from "./module-symbols.js"
import { unwrapRule } from "./numeric.js"
import { selectorResult } from "./pattern-coverage.js"
import { StateEntry } from "./state-entry.js"
import { SymbolLinks, tokens } from "./symbol-links.js"
import { matchingType } from "./value-patterns.js"
import { optionalEventType, type ValueType } from "./value-types.js"
import { SymbolTypes } from "./symbol-types.js"

type Binding = ConstructorPattern | RecordPatternField

// Only completed, positive conjuncts can select a declaration for this read.
function* precedingChecks(
  condition: RuleExpr | undefined,
  read: AstNode,
  includeGuards = false,
): Iterable<RuleCompareOrMatch> {
  if (!condition) return
  const expr = unwrapRule(condition)
  if (isRuleBinaryExpr(expr) && expr.op === "and") {
    yield* precedingChecks(expr.left, read, includeGuards)
    yield* precedingChecks(expr.right, read, includeGuards)
  } else if (isRuleCompareOrMatch(expr)) {
    if (includeGuards && expr.whereClause) yield* precedingChecks(expr.whereClause, read, true)
    if (expr.$cstNode && read.$cstNode && expr.$cstNode.end <= read.$cstNode.offset) yield expr
  }
}

export function provenEventTag(node: AstNode) {
  const arm = AstUtils.getContainerOfType(node, isRuleArm)
  const condition = arm?.condition ?? AstUtils.getContainerOfType(node, isFactDecl)?.expr
  for (const { subject, compOp, right } of precedingChecks(condition, node, true)) {
    if (compOp !== "==") continue
    const [path, literal] = isLiteralValue(subject) ? [right, subject] : [subject, right]
    if (
      isCallOrPathValue(path) &&
      !path.isCall &&
      path.path === "event.type" &&
      !resolvePatternBinding(path, "event") &&
      isLiteralValue(literal) &&
      isStringLiteral(literal.value)
    ) {
      return literal.value.value
    }
  }
}

interface CompletionScope {
  types: SymbolTypes
  recoverChild(name: string): Machine | undefined
  factEvents: readonly string[] | undefined
}

// Only project as far as the source path goes. ValueTypes retains declaration
// identities across recursive aliases and private types in child signatures.
export class ValueSymbols {
  readonly types: SymbolTypes
  private readonly context
  private readonly entry
  private readonly events
  private triggers?: ReturnType<typeof choiceTriggers>
  private readonly facts: ValueType
  private readonly factTags = new Map<string, NamedAstNode[]>()

  constructor(
    private readonly machine: Machine,
    private readonly links: SymbolLinks,
    private readonly completion?: CompletionScope,
  ) {
    const declarations = machineTypes(machine)
    for (const local of machine.typeDecls)
      if (declarations.some((d) => d !== local && d.name === local.name))
        links.duplicates.add(local)
    this.types = completion?.types ?? new SymbolTypes(new Map(declarations.map((t) => [t.name, t])))
    this.context = machine.sections.filter(isContextSection).flatMap((s) => s.fields)
    this.entry = new StateEntry(this.context, this.types, () => {})
    this.events = machine.sections.flatMap((s) =>
      isEventsSection(s) || isInternalEventsSection(s)
        ? s.events.map((event) => ({ ...eventRecord(event), event }))
        : [],
    )
    const fields: { name: string; type: ValueType; source: AstNode }[] = []
    this.facts = [{ fields }]
    for (const fact of sortFactsTopologically(collectMachineFacts(machine)).ordered) {
      const expr = unwrapRule(fact.expr)
      const type =
        isRuleCompareOrMatch(expr) && !expr.compOp && !expr.isMatch
          ? this.value(expr.subject)
          : ["boolean"]
      fields.push({ name: fact.name, type, source: fact })
    }
  }

  childInputs(invoke: Invoke, child: Machine) {
    const fields = child.sections.filter(isInputSection).flatMap((s) => s.fields)
    for (const input of invoke.inputs)
      this.links.unique(
        tokens(input, "name")[0],
        fields.filter((f) => f.name === input.name),
      )
  }

  visit(node: AstNode) {
    if (isAssignment(node) || (isParam(node) && node.$containerProperty === "refinements"))
      this.links.unique(
        tokens(node, "name")[0],
        this.context.filter((f) => f.name === node.name),
      )
    else if (isNamedTypeRef(node)) this.types.protectKeys(node, this.links)
    else if (isChoiceState(node)) this.choice(node)
    else if (isPureGuardCall(node)) {
      const target = resolveCall(node)
      if (target?.kind === "predicate") this.links.add(tokens(node, "path")[0], target.decl)
    } else if (isCallOrPathValue(node)) this.value(node)
    else if (isConstructorPattern(node) && !bindingName(node))
      this.constructorPath(patternName(node), tokens(node, "name"))
    else if (isRecordPatternField(node)) this.recordField(node)
    else if (isNamedPatternArg(node)) this.payload(node)
  }

  private constructorPath(name: string, [head, tag]: LeafCstNode[]) {
    if (head && tag) {
      const owner = this.types.declarations.get(head.text)
      if (isDataDecl(owner)) this.links.add(head, owner)
    }
    const ctor = resolveConstructor(this.types.declarations, name)
    if (!ctor) return
    const decl = this.types.declarations.get(ctor.owner)
    this.links.add(head, decl)
    if (isDataDecl(decl) && tag)
      this.links.unique(
        tag,
        decl.variants.filter((v) => v.name === tag.text),
      )
    return ctor
  }

  private field(source: ValueType, leaf: LeafCstNode) {
    const key = leaf.text
    if (source === this.facts || key === "type" || key === "_tag" || key === "_adt")
      this.discriminant(source, leaf)
    const { targets, fixed } = this.types.fieldDeclarations(source, key, this.context)
    if (fixed) {
      for (const target of targets) this.links.blocked.add(target)
    } else this.links.unique(leaf, targets)
    return this.types.project(source, [key], "match") ?? []
  }

  private discriminant(source: ValueType, leaf: LeafCstNode) {
    const read = leaf.astNode
    if (!isCallOrPathValue(read) || read.$cstNode?.end !== leaf.end) return
    const test = read.$container
    if (!isRuleCompareOrMatch(test)) return
    const tags: NamedAstNode[] = []
    if (source === this.facts) tags.push(...(this.factTags.get(leaf.text) ?? []))
    else if (leaf.text === "type") {
      // A fact can also forward the entire event, not just its tag.
      for (const entry of this.events) if (source.includes(entry)) tags.push(entry.event)
    } else {
      for (const atom of source) {
        const owner = typeof atom === "string" ? atom : "fields" in atom && atom.dataVariant?.owner
        if (!owner) continue
        const decl = this.types.declarations.get(owner)
        if (isDataDecl(decl) && leaf.text === "_tag") tags.push(...decl.variants)
        else if (decl) tags.push(decl)
      }
    }
    if (!tags.length) return
    // Preserve the tag's origin through direct aliases in the sorted facts.
    if (!test.compOp && !test.isMatch) {
      const fact = AstUtils.getContainerOfType(test, isFactDecl)
      if (fact && unwrapRule(fact.expr) === test) this.factTags.set(fact.name, tags)
      return
    }
    const other = test.subject === read ? (test.pattern ?? test.right) : test.subject
    if (!isLiteralValue(other) && !isLiteralPattern(other)) return
    if (!isStringLiteral(other.value)) return
    const literal = other.value.value
    // A discriminator depends on a spelling in a string literal. Leave the
    // string alone and reject the incomplete rename in either direction.
    for (const tag of tags) if (tag.name === literal) this.links.blocked.add(tag)
  }

  private project(source: ValueType, path: LeafCstNode[]) {
    for (const leaf of path) source = this.field(source, leaf)
    return source
  }

  output(branch: InvokeBranch): ValueType {
    const invoke = branch.$container
    if (branch.kind !== "onDone") return []
    const actor = invoke.actor?.ref
    if (actor) return this.types.resolve(actor.returnType, true)
    const children =
      invoke.child && getModuleSymbols(this.machine.$container).byName.get(invoke.child)
    const child =
      children?.length === 1
        ? children[0]
        : invoke.child && this.completion?.recoverChild(invoke.child)
    const output = isMachine(child) && child.sections.find(isOutputSection)
    return output ? this.types.resolve(output.type) : []
  }

  root(node: AstNode, name: string): ValueType | undefined {
    if (name !== "ctx" && AstUtils.hasContainerOfType(node, isGuardDecl)) return
    if (name !== "input" && AstUtils.hasContainerOfType(node, isFieldDecl)) return
    if (name === "facts") return this.facts
    if (name === "event") {
      const transition = AstUtils.getContainerOfType(node, isEventTransition)
      if (transition) {
        const sources = new Set(eventReferences(transition).map((ref) => ref.ref))
        return this.events.filter((entry) => sources.has(entry.event))
      }
      const branch = AstUtils.getContainerOfType(node, isInvokeBranch)
      if (branch) return [{ fields: [{ name: "output", type: this.output(branch) }] }]
      const choice = AstUtils.getContainerOfType(node, isChoiceState)
      if (choice && !AstUtils.hasContainerOfType(node, isChoiceArm)) {
        const incoming = (this.triggers ??= choiceTriggers(this.machine)).get(choice)
        if (!incoming || incoming.has("lifecycle")) return []
        return this.events.filter((entry) => incoming.has(entry.event))
      }
      const owner = eventContract(node)
      // A fact may forward an entire event through several aliases. Limit
      // those copies to the consumer's domain only for a scoped completion.
      const tags = isFactsSection(owner) && this.completion?.factEvents
      const events = owner
        ? this.events.filter(
            (e) =>
              (!tags || tags.includes(e.event.name)) &&
              owner.domain?.events.some((r) => r.ref === e.event),
          )
        : this.events
      if (owner?.domain?.wrapper) return optionalEventType(events)
      const tag = provenEventTag(node)
      if (tag) return events.filter((entry) => entry.event.name === tag)
      return events
    }
    const state = AstUtils.getContainerOfType(node, isStateNode)
    if (name === "ctx" || name === "context")
      return [{ fields: [...this.entry.contextAt(state).values()] }]
    if (name === "input") {
      if (AstUtils.hasContainerOfType(node, isFieldDecl))
        return [{ fields: this.machine.sections.filter(isInputSection).flatMap((s) => s.fields) }]
      if (isCompoundState(state) && state.params.length) return [{ fields: state.params }]
    }
  }

  value(node: AstNode): ValueType {
    if (!isCallOrPathValue(node)) return []
    const path = tokens(node, "path")
    const [head, ...tail] = path
    if (!head) return []
    if (!node.isCall) {
      const binding = resolvePatternBinding(node, head.text)
      if (binding) {
        const source = this.captured(binding, node)
        // { memo } is both the field reference and the local binder. The
        // language has no separate alias syntax for this shorthand.
        const target = isRecordPatternField(binding)
          ? this.links.targets.get(tokens(binding, "name")[0]!)
          : binding
        this.links.add(head, target)
        return this.project(source, tail)
      }
      const param = lexicalParameter(node, head.text)
      if (param) {
        this.links.add(head, param)
        return this.project(this.types.resolve(param.type), tail)
      }
      const source = this.root(node, head.text)
      if (source) return this.project(source, tail)
    }
    const call = resolveCall(node)
    if (call?.kind === "builtin") return []
    if (call?.kind === "predicate") {
      this.links.add(head, call.decl)
      return ["boolean"]
    }
    const ctor = this.constructorPath(node.path, path)
    if (ctor?.name.includes("."))
      return [{ fields: [...ctor.params], dataVariant: { owner: ctor.owner, name: ctor.name } }]
    if (ctor) return [ctor.owner]
    const variant = builtinVariant(node.path)
    return variant ? [{ variant, payload: node.args[0] ? this.value(node.args[0]) : [] }] : []
  }

  private choice(node: ChoiceState): ValueType {
    const [root, ...tail] = tokens(node, "selector")
    if (root?.text === "ctx" && tail.length) return this.project(this.root(node, "ctx")!, tail)
    const rule = this.machine.rulesets.find((r) => r.name === node.selector)
    return rule ? selectorResult(rule, this.types) : []
  }

  subject(pattern: Pattern): ValueType {
    const parent = pattern.$container
    if (isRecordPatternField(parent)) return this.recordField(parent)
    if (isPatternArg(parent)) return this.payload(parent)
    if (isRuleArm(parent)) return this.root(parent, "event") ?? []
    if (isRuleCompareOrMatch(parent)) return this.value(parent.subject)
    if (isChoiceArm(parent)) return this.choice(parent.$container)
    return this.selector(parent.$container)
  }

  selector(node: ChoiceState | MatchTransitionBody | InvokeBranch): ValueType {
    if (isChoiceState(node)) return this.choice(node)
    if (isInvokeBranch(node)) return this.output(node)
    const rule = node.ruleset?.ref
    return rule ? selectorResult(rule, this.types) : []
  }

  recordField(node: RecordPatternField): ValueType {
    const path = tokens(node, "name")
    const pattern = node.$container
    const source = this.project(matchingType(this.subject(pattern), pattern, this.types), path)
    if (!node.pattern && path[0] && !this.links.targets.has(path[0])) {
      this.links.add(path[0], node)
      this.links.blocked.add(node)
    }
    return source
  }

  payload(arg: PatternArg): ValueType {
    return this.argument(arg.$container, arg.$container.args.indexOf(arg), arg)
  }

  // Empty argument slots have an index but no PatternArg during completion.
  argument(pattern: ConstructorPattern, index: number, arg?: PatternArg): ValueType {
    const builtin = builtinVariant(patternName(pattern))
    if (builtin) return index === 0 ? this.types.payload(this.subject(pattern), builtin) : []
    const ctor = resolveConstructor(this.types.declarations, pattern.name)
    if (!ctor) return []
    const param = isNamedPatternArg(arg)
      ? ctor.params.find((p) => p.name === arg.fieldName)
      : ctor.params[index]
    if (isNamedPatternArg(arg) && isParam(param)) this.links.add(tokens(arg, "fieldName")[0], param)
    return param ? this.types.resolve(param.type) : []
  }

  captured(binding: Binding, read: AstNode): ValueType {
    let source = isRecordPatternField(binding) ? this.recordField(binding) : this.subject(binding)
    // Only completed conjuncts of this binder's own guard can select an
    // individual ADT variant. Do not leak a proof from another arm or shadow.
    const owner = AstUtils.getContainerOfType(
      binding,
      (n) => isMatchArm(n) || isChoiceArm(n) || isRuleArm(n) || isRuleCompareOrMatch(n),
    )
    for (const expr of precedingChecks(owner?.whereClause, read)) {
      if (
        expr.pattern &&
        isCallOrPathValue(expr.subject) &&
        !expr.subject.isCall &&
        expr.subject.path === binding.name &&
        resolvePatternBinding(expr.subject, binding.name) === binding
      ) {
        source = matchingType(source, expr.pattern, this.types)
      }
    }
    return source
  }
}
