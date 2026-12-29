import {
  AstUtils,
  GrammarUtils,
  UriUtils,
  type AstNode,
  type LangiumDocument,
  type LangiumDocuments,
} from "langium"
import { covers, businessTags, domainKeys, domainNames, eventContract } from "./event-domains.js"
import { choiceTriggers } from "./choice.js"
import { eventReferences } from "./event-references.js"
import { collectMachineFacts, sortFactsTopologically } from "./facts-utils.js"
import {
  isChildInput,
  isChoiceArm,
  isChoiceState,
  isCompoundState,
  isContextSection,
  isDataDecl,
  isErrorDecl,
  isEventTransition,
  isFactDecl,
  isFieldDecl,
  isFinalState,
  isGuardDecl,
  isInputSection,
  isInvokeBranch,
  isMachine,
  isMatchArm,
  isMatchTransitionBody,
  isModel,
  isNewtypeDecl,
  isOutputSection,
  isPredicateDecl,
  isRegion,
  isRulesetDecl,
  isRuleArm,
  isRuleCompareOrMatch,
  isRulesetGuard,
  isStateNode,
  isTopLevelDecl,
  type ActionCall,
  type CallOrPathValue,
  type ChoiceState,
  type InvokeBranch,
  type Machine,
  type ServiceDecl,
  type TopLevelDecl,
} from "./generated/ast.js"
import {
  collectPatternBindings,
  getModuleSymbols,
  machineTypes,
  resolvePatternBinding,
  lexicalParameter,
  isConditionDeclaration,
} from "./module-symbols.js"
import { ensureRuleResults } from "./machine-values.js"
import { unwrapRule } from "./numeric.js"
import { protectedRuleKeys } from "./rule-values.js"
import { SymbolLinks } from "./symbol-links.js"
import { SymbolTypes } from "./symbol-types.js"
import { ValueSymbols, provenEventTag } from "./value-symbols.js"
import { primitive, type ValueType } from "./value-types.js"

type Declaration = Machine | TopLevelDecl | ServiceDecl

// Recovery trees have their own index. Read the healthy siblings' index for
// completion only, never publishing a broken buffer's declarations to them.
export function moduleNames(document: LangiumDocument, documents: LangiumDocuments) {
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
  if (!parserErrors.length && !lexerErrors.length) return new SymbolTypes(declarations)

  // A trailing dot or an empty guard reference isolates the buffer. Resolve
  // its missing names against healthy exports, never in the reverse direction.
  const names = moduleNames(document, documents)
  // Constructor patterns may be the first use of a sibling ADT.
  for (const [name, decl] of names)
    if (isTopLevelDecl(decl) && !declarations.has(name)) declarations.set(name, decl)
  return new SymbolTypes(declarations, (ref) => {
    if (AstUtils.getContainerOfType(ref, isModel) !== machine.$container) return
    const decl = names.get(ref.name)
    if (isTopLevelDecl(decl)) return decl
  })
}

export const namesOf = (nodes: readonly { name: string }[]) => nodes.map((node) => node.name)

export function canMatch(branch: InvokeBranch, documents: LangiumDocuments) {
  if (branch.kind !== "onDone") return false
  const name = branch.$container.child
  if (!name) return true
  const child = moduleNames(AstUtils.getDocument(branch), documents).get(name)
  return isMachine(child) && child.sections.some(isOutputSection)
}

function incomingEvents(node: AstNode, machine: Machine) {
  const choice = AstUtils.getContainerOfType(node, isChoiceState)
  if (choice) return businessTags(choiceTriggers(machine).get(choice))
  const edge = AstUtils.getContainerOfType(node, isEventTransition)
  return edge && eventReferences(edge).map((r) => r.$refText)
}

function visibleFacts(node: AstNode, machine: Machine) {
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
    !AstUtils.hasContainerOfType(node, isRulesetDecl) &&
    !AstUtils.getContainerOfType(node, isMatchTransitionBody)?.ruleset?.ref &&
    !(choice && machine.rulesets.some((rule) => rule.name === choice.selector))
  )
    return []
  const facts = collectMachineFacts(machine)
  const domain = domainKeys(eventContract(node)?.domain) ?? incomingEvents(node, machine)
  const visible = facts.filter((f) => covers(domainKeys(f.$container.domain), domain))
  if (!current) return namesOf(visible)
  // Referencing a later fact is valid unless it depends on the one being edited.
  const { ordered, dependencies } = sortFactsTopologically(facts)
  const blocked = new Set([current.name])
  for (const { name } of ordered)
    if ([...(dependencies.get(name) ?? [])].some((dep) => blocked.has(dep))) blocked.add(name)
  return namesOf(visible).filter((name) => !blocked.has(name))
}

// Resolution may record intermediate symbol links. A completion owns these
// links exclusively, never changing the snapshot used by rename/definition.
export function completionSymbols(machine: Machine, documents: LangiumDocuments, at: AstNode) {
  const types = completionTypes(machine, documents)
  const doc = AstUtils.getDocument(machine)
  const domain = eventContract(at)?.domain
  const events = domainNames(domain) ?? incomingEvents(at, machine)
  const tag = domain && !domain.wrapper && provenEventTag(at)
  return new ValueSymbols(machine, new SymbolLinks(), {
    types,
    factEvents: tag && events?.includes(tag) ? [tag] : events,
    recoverChild(name) {
      const child = moduleNames(doc, documents).get(name)
      return isMachine(child) ? child : undefined
    },
  })
}

// Root names and member access must observe the same visibility boundaries.
// Parameters and pattern captures are resolved before ambient names.
export function visibleRoots(node: AstNode, machine: Machine) {
  const roots = new Set<string>()
  if (
    AstUtils.hasContainerOfType(
      node,
      (n) => isPredicateDecl(n) || n.$containerProperty === "initialArgs",
    )
  )
    return roots
  if (AstUtils.hasContainerOfType(node, isFieldDecl)) {
    if (
      AstUtils.hasContainerOfType(node, isContextSection) &&
      machine.sections.some((s) => isInputSection(s) && s.fields.length)
    )
      roots.add("input")
    return roots
  }
  // The first empty initial argument has no value node yet.
  if (isMachine(node) || isCompoundState(node) || isRegion(node)) return roots
  if (machine.sections.some((s) => isContextSection(s) && s.fields.length)) roots.add("ctx")
  if (AstUtils.hasContainerOfType(node, isGuardDecl)) return roots
  const owner = eventContract(node)
  if (owner) {
    if (owner.domain) roots.add("event")
  } else {
    const state = AstUtils.getContainerOfType(node, isStateNode)
    if (isCompoundState(state) && state.params.length) roots.add("input")
    if (state && !isFinalState(state) && !AstUtils.hasContainerOfType(node, isChildInput)) {
      const selector = isChoiceState(state) && !AstUtils.hasContainerOfType(node, isChoiceArm)
      const business = selector
        ? businessTags(choiceTriggers(machine).get(state))
        : AstUtils.hasContainerOfType(node, isEventTransition)
      if (
        business ||
        (!selector &&
          (!AstUtils.hasContainerOfType(node, isRulesetGuard) ||
            AstUtils.hasContainerOfType(node, isInvokeBranch)))
      )
        roots.add("event")
    }
  }
  if (visibleFacts(node, machine).length) roots.add("facts")
  return roots
}

function eventReceiver(node: AstNode, values: ValueSymbols): ValueType {
  const fallback = { name: "type", type: ["string"] }
  const edge = AstUtils.getContainerOfType(node, isEventTransition)
  const domain = eventContract(node)?.domain
  const refs = edge ? eventReferences(edge) : domain?.events
  if (refs) {
    const source = edge ?? domain!
    if (
      refs.some((ref) => !ref.ref) ||
      refs.length !== GrammarUtils.findNodesForKeyword(source.$cstNode, "|").length + 1
    )
      return domain?.wrapper ? [] : [{ fields: [fallback] }]
    return values.root(node, "event") ?? []
  }
  if (
    AstUtils.hasContainerOfType(node, isChoiceState) &&
    !AstUtils.hasContainerOfType(node, isChoiceArm)
  )
    return values.root(node, "event") ?? []
  const fields = AstUtils.hasContainerOfType(node, isRulesetGuard) ? [] : [fallback]
  const branch = AstUtils.getContainerOfType(node, isInvokeBranch)
  if (branch?.kind === "onError") fields.push({ name: "error", type: ["unknown"] })
  else if (branch) {
    const output = values.output(branch)
    if (output.length) return [{ fields: [...fields, { name: "output", type: output }] }]
  }
  return [{ fields }]
}

// Enumerate a finite set of names, then require each candidate on every
// present alternative. Optional fields remain optional through projection.
export function fieldNames(type: ValueType, types: SymbolTypes): string[] {
  const present = type.filter((t) => t !== "null" && t !== "undefined" && t !== "never")
  const first = present[0]
  if (!first || present.some((t) => t === "any" || t === "unknown")) return []
  let names: string[] = []
  if (typeof first === "string") {
    const decl = types.declarations.get(first)
    if (isDataDecl(decl)) names = namesOf(decl.variants[0]?.params ?? [])
    else if (isErrorDecl(decl)) names = ["_tag", ...namesOf(decl.params)]
    else if (isNewtypeDecl(decl)) names = ["value"]
    else if (primitive(first) === "string") names = ["length"]
  } else if ("fields" in first) names = namesOf(first.fields)
  else if ("variant" in first) {
    names = ["_adt", "_tag"]
    if (first.variant.payload) names.push(first.variant.payload.field)
  } else if ("element" in first) names = ["length"]
  return [...new Set(names)].filter(
    (key) => /^[_a-zA-Z]\w*$/.test(key) && types.project(present, [key]),
  )
}

export function members(
  node: ActionCall | CallOrPathValue | ChoiceState,
  root: string,
  steps: string[],
  machine: Machine,
  documents: LangiumDocuments,
) {
  const rule = AstUtils.hasContainerOfType(
    node,
    (n) => isRulesetDecl(n) || isFactDecl(n) || isConditionDeclaration(n),
  )
  if (rule && steps.some((key) => protectedRuleKeys.has(key))) return []
  const binding = resolvePatternBinding(node, root)
  const parameter = lexicalParameter(node, root)
  if (!binding && !parameter) {
    if (isChoiceState(node) && root !== "ctx") return []
    if (!["ctx", "event", "facts", "input"].includes(root)) return
    if (root === "facts") {
      const allowed = visibleFacts(node, machine).filter(
        (name) => !rule || !protectedRuleKeys.has(name),
      )
      if (!steps.length) return allowed
      if (!allowed.includes(steps[0]!)) return []
    } else if (!visibleRoots(node, machine).has(root)) return []
  }
  const values = completionSymbols(machine, documents, node)
  const { types } = values
  let source: ValueType | undefined
  if (binding && !isChoiceState(node)) {
    ensureRuleResults(machine, types)
    source = values.captured(binding, node)
  } else if (parameter) source = types.resolve(parameter.type)
  else if (root === "event") source = eventReceiver(node, values)
  else source = values.root(node, root)
  const receiver = source && types.project(source, steps)
  if (!receiver) return []
  return fieldNames(receiver, types).filter((key) => !rule || !protectedRuleKeys.has(key))
}

// A cursor immediately after "if" or "=>" may not have a value node yet.
// Use the enclosing arm and its delimiter before falling back to outer names.
export function scopedValues(node: AstNode, offset: number) {
  const machine = AstUtils.getContainerOfType(node, isMachine)
  if (!machine) return []
  const current = AstUtils.getContainerOfType(node, isConditionDeclaration)
  const table = AstUtils.getContainerOfType(node, isRulesetDecl)
  const locals = new Set<string>()
  for (let n: AstNode | undefined = node; n && n !== current && n !== table; n = n.$container) {
    if (isRuleArm(n)) {
      const arrow = GrammarUtils.findNodeForKeyword(n.$cstNode, "=>")
      if (n.eventPattern && (n.eventPattern.$cstNode?.end ?? Infinity) <= offset)
        collectPatternBindings(n.eventPattern, locals)
      if (arrow && arrow.end <= offset && n.condition) {
        const condition = unwrapRule(n.condition)
        if (isRuleCompareOrMatch(condition)) collectPatternBindings(condition.pattern, locals)
      }
    }
    if (isChoiceArm(n) || isMatchArm(n)) collectPatternBindings(n.pattern, locals)
    if (!isRuleCompareOrMatch(n)) continue
    // Immediately after "if" the clause itself can still be missing.
    const guardToken =
      GrammarUtils.findNodeForKeyword(n.$cstNode, "if") ??
      GrammarUtils.findNodeForKeyword(n.$cstNode, "where")
    if (guardToken && guardToken.end <= offset) collectPatternBindings(n.pattern, locals)
  }

  const items = new Map<string, string>()
  function add(name: string | undefined, detail: string) {
    if (name && !items.has(name)) items.set(name, detail)
  }
  for (const name of locals) add(name, "Pattern binding")
  add(table?.parameter?.name, "Ruleset parameter")
  for (const p of current?.params ?? [])
    add(p.name, isGuardDecl(current) ? "Guard parameter" : "Predicate parameter")
  for (const root of visibleRoots(node, machine))
    add(root, root === "ctx" ? "Machine context" : "Value root")
  if (
    !isMachine(node) &&
    !isCompoundState(node) &&
    !isRegion(node) &&
    !AstUtils.hasContainerOfType(
      node,
      (n) => isFieldDecl(n) || n.$containerProperty === "initialArgs",
    )
  )
    for (const pred of machine.predicates) if (pred !== current) add(pred.name, "Predicate")
  return Array.from(items, ([label, detail]) => ({ label, detail }))
}
