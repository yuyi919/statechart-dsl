import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import {
  isCallOrPathValue,
  isErrorDecl,
  isEventTransition,
  isInputSection,
  isNamedTypeRef,
  isOutputSection,
  type Machine,
  type Section,
} from "./generated/ast.js"
import { childDiagnostics, resolveChildren } from "./child-invokes.js"
import { choiceTriggers } from "./choice.js"
import { StateEntry } from "./state-entry.js"
import { clearRuleResults } from "./ruleset-result.js"
import { buildTypeRegistry } from "./rule-types.js"
import { checkEventDomains } from "./event-domains.js"
import { FactTypes } from "./fact-types.js"
import { typeDeclaration, machineTypes } from "./module-symbols.js"
import { ValueTypes } from "./value-types.js"
import { machineAnalysis, validationPolicy } from "./machine-analysis.js"
import { createValueChecks } from "./value-scope.js"
import { createInitialChecks, checkInputRead } from "./initial-values.js"
import { createRuleChecks } from "./rule-checks.js"
import { createTransitionChecks } from "./transition-values.js"

export function checkSignatureSection(section: Section, accept: ValidationAcceptor) {
  // Only public signatures require the host to know the nominal brand.
  // Walk declaration identities once per use, including recursive payloads.
  if (section.$type !== "ContextSection" && section.$type !== "InternalEventsSection") {
    for (const node of AstUtils.streamAllContents(section)) {
      if (!isNamedTypeRef(node)) continue
      const decl = typeDeclaration(node)
      if (!decl || decl.$container !== section.$container) continue
      const pending = new Set([decl])
      for (const type of pending) {
        if (isErrorDecl(type)) {
          accept(
            "error",
            `Public contract exposes private error '${type.name}'. Move its declaration to the module top level.`,
            { node, property: "name" },
          )
          continue
        }
        for (const ref of AstUtils.streamAllContents(type)) {
          if (!isNamedTypeRef(ref)) continue
          const dependency = typeDeclaration(ref)
          if (dependency?.$container === section.$container) pending.add(dependency)
        }
      }
    }
  }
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

// A shared body is checked once per trigger. Report identical diagnostics
// at a given source site only once, preserving distinct counterexamples.
function sharedDiagnostics(accept: ValidationAcceptor): ValidationAcceptor {
  const seen = new WeakMap<AstNode, Set<string>>()
  return (severity, message, info) => {
    if (AstUtils.getContainerOfType(info.node, isEventTransition)?.additionalEvents.length) {
      const keys = seen.get(info.node) ?? new Set<string>()
      const { property, index, keyword, range, code } = info
      const key = JSON.stringify([severity, message, property, index, keyword, range, code])
      if (keys.has(key)) return
      keys.add(key)
      seen.set(info.node, keys)
    }
    accept(severity, message, info)
  }
}

export function checkMachineValues(machine: Machine, accept: ValidationAcceptor) {
  clearRuleResults(machine.rulesets)
  // Incomplete editor buffers may contain recovery nodes without their value or pattern.
  if (AstUtils.getDocument(machine).parseResult.parserErrors.length) return
  const analysis = machineAnalysis(machine, accept)
  accept = sharedDiagnostics(accept)
  const children = resolveChildren(machine, accept, analysis.children)
  if (children.size) accept = childDiagnostics(children, accept)
  const declarations = machineTypes(machine)
  const policy = validationPolicy(analysis, declarations)
  for (const section of machine.sections) checkSignatureSection(section, accept)

  const types = new ValueTypes(new Map(declarations.map((d) => [d.name, d])))
  // A missing event parameter is checked against each trigger separately.
  // Keep any undefined from the declaration itself, including nested fields.
  const facts = new FactTypes(
    machine,
    types,
    buildTypeRegistry(machine, declarations),
    choiceTriggers(machine, analysis.nodes),
  )
  checkEventDomains(machine, analysis.nodes, facts, accept)
  const values = createValueChecks(machine, types, facts, accept)
  const entry = new StateEntry(values.context, types, accept)
  const initial = createInitialChecks(values, policy, entry)
  const rules = createRuleChecks(values)
  rules.checkRules(analysis)
  const transitions = createTransitionChecks(values, policy, entry, children, rules.checkWhere)
  transitions.checkChildren()
  initial.checkRootArguments()
  for (const node of analysis.nodes) {
    initial.visit(node)
    transitions.visit(node)
    if (isCallOrPathValue(node)) checkInputRead(node, values, policy)
  }
  transitions.checkCycles()
  initial.checkStartup()
}
