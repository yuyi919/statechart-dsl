import {
  AstUtils,
  CstUtils,
  GrammarUtils,
  UriUtils,
  type LangiumDocuments,
  type LangiumDocument,
} from "langium"
import type { CompletionContext, NextFeature } from "langium/lsp"
import { CompletionItemKind } from "vscode-languageserver"
import { variants } from "./builtin-adt.js"
import { eventCase } from "./optional-events.js"
import { covers, businessTags, domainKeys, eventContract } from "./event-domains.js"
import { choiceTriggers } from "./choice.js"
import { eventReferences } from "./event-references.js"
import { collectMachineFacts, sortFactsTopologically } from "./facts-utils.js"
import {
  RecordType,
  isActionDecl,
  isActorDecl,
  isCallOrPathValue,
  isChildInput,
  isChoiceState,
  isChoiceArm,
  isMatchArm,
  isCompoundState,
  isConstructorPattern,
  isContextSection,
  isDataDecl,
  isDelaysSection,
  isEventTransition,
  isFactDecl,
  isFieldDecl,
  isFinalState,
  isInputSection,
  isInvokeBranch,
  isMachine,
  isMatchTransitionBody,
  isModel,
  isOutputSection,
  isPredicateDecl,
  isGuardDecl,
  GuardCall,
  isRuleArm,
  isRulesetGuard,
  isServiceDecl,
  isStateNode,
  isTopLevelDecl,
  type CallOrPathValue,
  type Machine,
  type InvokeBranch,
  type ServiceDecl,
  type TopLevelDecl,
} from "./generated/ast.js"
import {
  getModuleSymbols,
  machineTypes,
  resolvePatternBinding,
  lexicalParameter,
} from "./module-symbols.js"
import { builtinPredicates } from "./builtin-predicates.js"
import { hostGuard } from "./predicates.js"
import { builtinTypeArity, ValueTypes } from "./value-types.js"
import { protectedRuleKeys } from "./rule-values.js"

type Declaration = Machine | TopLevelDecl | ServiceDecl

// Recovery trees have their own index. Read the healthy siblings' index for
// completion only, never publishing a broken buffer's declarations to them.
function moduleNames(document: LangiumDocument, documents: LangiumDocuments) {
  const { value, parserErrors, lexerErrors } = document.parseResult
  const names = new Map<string, Declaration | undefined>()
  if (!isModel(value)) return names
  const tables = [getModuleSymbols(value)]
  if (parserErrors.length || lexerErrors.length) {
    const dir = UriUtils.dirname(document.uri)
    for (const sibling of documents.getDocuments(dir)) {
      if (sibling === document || !UriUtils.equals(UriUtils.dirname(sibling.uri), dir)) continue
      const parsed = sibling.parseResult
      if (!parsed.parserErrors.length && !parsed.lexerErrors.length && isModel(parsed.value)) {
        tables.push(getModuleSymbols(parsed.value))
        break
      }
    }
  }
  for (const table of tables) {
    for (const [name, entries] of table.byName)
      names.set(name, entries.length === 1 && !names.has(name) ? entries[0] : undefined)
  }
  return names
}

export function completionTypes(machine: Machine, documents: LangiumDocuments) {
  const declarations = new Map(machineTypes(machine).map((d) => [d.name, d]))
  const document = AstUtils.getDocument(machine)
  const { parserErrors, lexerErrors } = document.parseResult
  if (!parserErrors.length && !lexerErrors.length) return new ValueTypes(declarations)

  // A trailing dot or an empty guard reference isolates the buffer. Resolve
  // its missing names against healthy exports, never in the reverse direction.
  const names = moduleNames(document, documents)
  return new ValueTypes(declarations, (ref) => {
    if (AstUtils.getContainerOfType(ref, isModel) !== machine.$container) return
    const decl = names.get(ref.name)
    if (isTopLevelDecl(decl)) {
      declarations.set(decl.name, decl)
      return decl
    }
  })
}

const namesOf = (nodes: readonly { name: string }[]) => nodes.map((node) => node.name)

export function canMatch(branch: InvokeBranch, documents: LangiumDocuments) {
  if (branch.kind !== "onDone") return false
  const name = branch.$container.child
  if (!name) return true
  const child = moduleNames(AstUtils.getDocument(branch), documents).get(name)
  return isMachine(child) && child.sections.some(isOutputSection)
}

function eventFields(node: CallOrPathValue, documents: LangiumDocuments) {
  if (AstUtils.hasContainerOfType(node, (n) => isChildInput(n) || isFinalState(n))) return []
  const edge = AstUtils.getContainerOfType(node, isEventTransition)
  if (edge) {
    // A shared transition is checked once per trigger. An unresolved
    // alternative proves nothing about its payload.
    const triggers = eventReferences(edge).map((ref) => ref.ref)
    if (triggers.length !== GrammarUtils.findNodesForKeyword(edge.$cstNode, "|").length + 1)
      return ["type"]
    const common = triggers[0]?.params.filter((p) =>
      triggers.every((event) => event?.params.some((other) => other.name === p.name)),
    )
    return ["type", ...namesOf(common ?? [])]
  }
  const branch = AstUtils.getContainerOfType(node, isInvokeBranch)
  const choice = AstUtils.getContainerOfType(node, isChoiceState)
  if (choice && !AstUtils.hasContainerOfType(node, isChoiceArm)) {
    const incoming = choiceTriggers(AstUtils.getContainerOfType(choice, isMachine)!).get(choice)
    if (!incoming?.size || incoming.has("lifecycle")) return []
    const triggers = [...incoming].filter((t) => t !== "lifecycle")
    return [
      "type",
      ...namesOf(
        triggers[0]!.params.filter((p) =>
          triggers.every((event) => event.params.some((other) => other.name === p.name)),
        ),
      ),
    ]
  }
  const fields = AstUtils.hasContainerOfType(node, isRulesetGuard) ? [] : ["type"]
  if (branch) {
    if (branch.kind === "onError") return [...fields, "error"]
    const invoke = branch.$container
    if (invoke.actor?.ref || (invoke.child && canMatch(branch, documents)))
      return [...fields, "output"]
  }
  if (AstUtils.hasContainerOfType(node, (n) => isFactDecl(n) || isRuleArm(n))) {
    const domain = eventContract(node)?.domain
    if (!domain) return []
    if (domain.wrapper) return ["_adt", "_tag"]
    return ["type", ...domain.events.flatMap((r) => namesOf(r.ref?.params ?? []))]
  }
  return fields
}

function visibleFacts(node: CallOrPathValue, machine: Machine) {
  const current = AstUtils.getContainerOfType(node, isFactDecl)
  const choice = AstUtils.getContainerOfType(node, isChoiceState)
  if (
    (choice && !AstUtils.hasContainerOfType(node, isChoiceArm)) ||
    (AstUtils.hasContainerOfType(node, isMatchTransitionBody) &&
      !AstUtils.hasContainerOfType(node, isMatchArm))
  )
    return []
  if (
    !current &&
    !AstUtils.hasContainerOfType(node, isRuleArm) &&
    !AstUtils.getContainerOfType(node, isMatchTransitionBody)?.ruleset?.ref &&
    !(choice && machine.rulesets.some((rule) => rule.name === choice.selector))
  )
    return []
  const facts = collectMachineFacts(machine)
  const edge = AstUtils.getContainerOfType(node, isEventTransition)
  const domain = choice
    ? businessTags(choiceTriggers(machine).get(choice))
    : edge
      ? eventReferences(edge).map((r) => r.$refText)
      : domainKeys(eventContract(node)?.domain)
  const visible = facts.filter((f) => covers(domainKeys(f.$container.domain), domain))
  if (!current) return namesOf(visible)
  // Referencing a later fact is valid unless it depends on the one being edited.
  const { ordered, dependencies } = sortFactsTopologically(facts)
  const blocked = new Set([current.name])
  for (const { name } of ordered)
    if ([...(dependencies.get(name) ?? [])].some((dep) => blocked.has(dep))) blocked.add(name)
  return namesOf(visible).filter((name) => !blocked.has(name))
}

function members(
  node: CallOrPathValue,
  root: string,
  machine: Machine,
  documents: LangiumDocuments,
) {
  if (
    resolvePatternBinding(node, root) ||
    AstUtils.hasContainerOfType(node, (n) => n.$containerProperty === "initialArgs")
  )
    return []
  if (AstUtils.hasContainerOfType(node, isFieldDecl))
    return root === "input"
      ? namesOf(machine.sections.flatMap((s) => (isInputSection(s) ? s.fields : [])))
      : []
  if (AstUtils.hasContainerOfType(node, isPredicateDecl)) return []
  if (root === "ctx")
    return namesOf(machine.sections.flatMap((s) => (isContextSection(s) ? s.fields : [])))
  if (AstUtils.hasContainerOfType(node, isGuardDecl)) return []
  if (root === "event") return eventFields(node, documents)
  if (root === "facts") return visibleFacts(node, machine)
  const state = AstUtils.getContainerOfType(node, isStateNode)
  return isCompoundState(state) ? namesOf(state.params) : []
}

function suggestions(labels: string[], kind: CompletionItemKind, detail: string) {
  return { suggestions: labels.filter(Boolean).map((label) => ({ label, kind, detail })) }
}

// QualifiedName is one datatype in Langium. Restrict edits to the segment
// at the cursor, including when error recovery kept only the trailing dot.
function dotted(ctx: CompletionContext, machine: Machine, documents: LangiumDocuments) {
  const { node, offset } = ctx
  if (!isCallOrPathValue(node) && !isConstructorPattern(node) && !isChoiceState(node)) return
  const property = isCallOrPathValue(node) ? "path" : isChoiceState(node) ? "selector" : "name"
  const path = GrammarUtils.findNodeForProperty(node.$cstNode, property)
  if (!path) return
  const [head, dot, tail, next] = CstUtils.flattenCst(path)
    .filter((leaf) => !leaf.hidden)
    .toArray()
  if (!head || dot?.text !== "." || offset < dot.end) return
  if (tail && offset > tail.end) {
    if (next && next.end <= offset && offset <= path.end) return { suggestions: [] }
    return
  }
  const range =
    tail && tail.text !== "." && tail.offset <= offset
      ? { tokenOffset: tail.offset, tokenEndOffset: tail.end }
      : { tokenOffset: offset, tokenEndOffset: offset }
  const root = head.text
  const param = lexicalParameter(node, root)
  const binding = resolvePatternBinding(node, root)
  if (binding && isCallOrPathValue(node) && !node.isCall) {
    const arm = AstUtils.getContainerOfType(binding, isRuleArm)
    if (arm && eventCase(arm)?.inner === binding) {
      const events = arm.$container.domain?.events.map((r) => r.ref) ?? []
      const common = events[0]?.params.filter((p) =>
        events.every((e) => e?.params.some((other) => other.name === p.name)),
      )
      return {
        ...range,
        ...suggestions(
          ["type", ...namesOf(common ?? [])].filter((n) => !protectedRuleKeys.has(n)),
          CompletionItemKind.Field,
          root,
        ),
      }
    }
  }
  if (param && isCallOrPathValue(node) && !node.isCall && !binding) {
    const types = completionTypes(machine, documents).resolve(param.type)
    const records = types.flatMap((t) =>
      typeof t !== "string" && "fields" in t ? [namesOf(t.fields)] : [],
    )
    const fields =
      records.length === types.length
        ? (records[0] ?? []).filter((key) => records.every((r) => r.includes(key)))
        : []
    return { ...range, ...suggestions(fields, CompletionItemKind.Field, root) }
  }
  if (isChoiceState(node)) {
    const fields = machine.sections.filter(isContextSection).flatMap((s) => s.fields)
    return {
      ...range,
      ...suggestions(root === "ctx" ? namesOf(fields) : [], CompletionItemKind.Field, root),
    }
  }
  if (
    isCallOrPathValue(node) &&
    !node.isCall &&
    ["ctx", "input", "event", "facts"].includes(root)
  ) {
    const rule = AstUtils.hasContainerOfType(
      node,
      (n) => isRuleArm(n) || isFactDecl(n) || isGuardDecl(n),
    )
    const fields = members(node, root, machine, documents).filter(
      (name) => !rule || !protectedRuleKeys.has(name),
    )
    return { ...range, ...suggestions(fields, CompletionItemKind.Field, root) }
  }
  if (isCallOrPathValue(node) && !node.isCall && resolvePatternBinding(node, root))
    return { suggestions: [] }
  const decl =
    machine.typeDecls.find((t) => t.name === root) ?? moduleNames(ctx.document, documents).get(root)
  const labels = isDataDecl(decl)
    ? namesOf(decl.variants)
    : variants.filter((v) => v.owner === root).map((v) => v.tag)
  return { ...range, ...suggestions(labels, CompletionItemKind.EnumMember, root) }
}

export function nameCompletions(
  ctx: CompletionContext,
  id: NextFeature,
  documents: LangiumDocuments,
) {
  const machine = AstUtils.getContainerOfType(ctx.node, isMachine)
  const lookup = () => moduleNames(ctx.document, documents)
  if (machine) {
    const path = dotted(ctx, machine, documents)
    if (path) return path
    // The second "guard" in "guard guard(x)" is a native cross-reference.
    // At a leaf suppress QualifiedName's unrelated contextual keywords.
    if (ctx.features.some((f) => f.type === GuardCall.$type)) {
      const labels = namesOf(machine.predicates).filter((name) => !hostGuard(machine, name))
      for (const [name, spec] of builtinPredicates)
        if (spec.site === "guardLeaf" && !hostGuard(machine, name)) labels.push(name)
      const typed = ctx.document.textDocument.getText().slice(ctx.tokenOffset, ctx.offset)
      const tokenOffset = typed === "!" || typed === "(" ? ctx.offset : ctx.tokenOffset
      const operators = tokenOffset === ctx.offset ? ["!", "("] : []
      return {
        tokenOffset,
        suggestions: [
          ...suggestions(
            [...operators, "guard", "not", "ruleset"],
            CompletionItemKind.Keyword,
            "Guard",
          ).suggestions,
          ...suggestions(labels, CompletionItemKind.Function, "Predicate").suggestions,
        ],
      }
    }
    if (id.property === "delay")
      return suggestions(
        namesOf(machine.sections.filter(isDelaysSection).flatMap((s) => s.delays)),
        CompletionItemKind.Constant,
        "Delay",
      )
    if (id.property === "child")
      return suggestions(
        namesOf([...lookup().values()].filter(isMachine).filter((m) => m !== machine)),
        CompletionItemKind.Class,
        "Child machine",
      )
    if (id.property === "requirements" && (isActorDecl(ctx.node) || isActionDecl(ctx.node))) {
      const used = GrammarUtils.findNodesForProperty(ctx.node.$cstNode, "requirements")
        .filter((n) => n.end <= ctx.tokenOffset || n.offset > ctx.offset)
        .map((n) => n.text)
      return suggestions(
        namesOf([...lookup().values()].filter(isServiceDecl)).filter(
          (name) => !used.includes(name),
        ),
        CompletionItemKind.Interface,
        "Service",
      )
    }
  }
  // NamedTypeRef, record and literal types all start at the same grammar slot.
  if (ctx.features.some((f) => f.type === RecordType.$type)) {
    const types = [...lookup().values()].filter(isTopLevelDecl)
    return suggestions(
      [
        ...builtinTypeArity.keys(),
        ...namesOf(types),
        ...namesOf(machine?.typeDecls ?? []),
        "true",
        "false",
        "null",
      ],
      CompletionItemKind.TypeParameter,
      "Type",
    )
  }
}
