import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import {
  isCallOrPathValue,
  isErrorDecl,
  isEventTransition,
  isEventsSection,
  isInputSection,
  isNamedTypeRef,
  isOutputSection,
  type Machine,
  type RulesetDecl,
  type Section,
} from "./generated/ast.js"
import { childDiagnostics, resolveChildren } from "./child-invokes.js"
import { choiceTriggers } from "./choice.js"
import { StateEntry } from "./state-entry.js"
import { clearRuleResults, needsRuleInference, rulesetReturnType } from "./ruleset-result.js"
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

// Follow local declaration identities once per use, including aliases and
// recursive payloads. Synthetic result types have no concrete source span.
function checkPublicTypes(
  root: AstNode,
  machine: Machine,
  accept: ValidationAcceptor,
  inferred?: RulesetDecl,
) {
  for (const node of AstUtils.streamAllContents(root)) {
    if (!isNamedTypeRef(node)) continue
    const decl = typeDeclaration(node)
    if (!decl || decl.$container !== machine) continue
    const pending = new Set([decl])
    for (const type of pending) {
      if (isErrorDecl(type)) {
        accept(
          "error",
          `Public contract exposes private error '${type.name}'. Move its declaration to the module top level.`,
          {
            node: !node.$cstNode && inferred ? inferred : node,
            property: "name",
            code: "private-error-exposure",
          },
        )
        continue
      }
      for (const ref of AstUtils.streamAllContents(type)) {
        if (!isNamedTypeRef(ref)) continue
        const dependency = typeDeclaration(ref)
        if (dependency?.$container === machine) pending.add(dependency)
      }
    }
  }
}

export function checkSignatureSection(section: Section, accept: ValidationAcceptor) {
  if (section.$type !== "ContextSection" && section.$type !== "InternalEventsSection")
    checkPublicTypes(section, section.$container, accept)
  const sections = section.$container.sections
  if (isOutputSection(section) && sections.find(isOutputSection) !== section)
    accept("error", "Duplicate output declaration.", { node: section, code: "duplicate-output" })
  if (!isInputSection(section)) return
  if (sections.find(isInputSection) !== section) {
    accept("error", "Duplicate input section.", { node: section, code: "duplicate-input" })
    return
  }
  const keys = new Set<string>()
  for (const node of section.fields) {
    if (keys.has(node.name))
      accept("error", `Duplicate input field '${node.name}'.`, {
        node,
        property: "name",
        code: "duplicate-input-field",
      })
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

// A completion can arrive before full validation, with a partial transition
// after a complete table. Reuse the actual rule checker on the intact prefix.
export function ensureRuleResults(machine: Machine, types?: ValueTypes) {
  if (!machine.rulesets.some(needsRuleInference)) return
  const { parserErrors, lexerErrors } = AstUtils.getDocument(machine).parseResult
  if (lexerErrors.length) return
  if (parserErrors.length) {
    const declarations = [
      ...machine.sections,
      ...machine.typeDecls,
      ...machine.predicates,
      ...machine.factsSections,
      ...machine.rulesets,
    ]
    const end = Math.max(...declarations.map((d) => d.$cstNode?.end ?? Infinity))
    // Chevrotain uses a synthetic offset (-1) at EOF. Only an actual state
    // following the declarations proves such a hole is outside the prefix.
    const states = machine.states[0]?.$cstNode?.offset ?? -1
    if (
      parserErrors.some(
        ({ token }) =>
          !(token.startOffset >= end || (token.tokenType.name === "EOF" && states >= end)),
      )
    )
      return
  }
  const decls = types ? [...types.declarations.values()] : machineTypes(machine)
  types ??= new ValueTypes(new Map(decls.map((d) => [d.name, d])))
  const facts = new FactTypes(machine, types, buildTypeRegistry(machine, decls), new Map())
  createRuleChecks(createValueChecks(machine, types, facts, () => {})).checkRules()
}

export function checkMachineValues(machine: Machine, accept: ValidationAcceptor) {
  clearRuleResults(machine.rulesets)
  const declarations = machineTypes(machine)
  const types = new ValueTypes(new Map(declarations.map((d) => [d.name, d])))
  // Incomplete editor buffers may contain recovery nodes without their value or pattern.
  if (AstUtils.getDocument(machine).parseResult.parserErrors.length) {
    ensureRuleResults(machine, types)
    return types
  }
  const analysis = machineAnalysis(machine, accept)
  accept = sharedDiagnostics(accept)
  const children = resolveChildren(machine, accept, analysis.children)
  if (children.size) accept = childDiagnostics(children, accept)
  const policy = validationPolicy(analysis, declarations)
  for (const section of machine.sections) checkSignatureSection(section, accept)

  // A missing event parameter is checked against each trigger separately.
  // Keep any undefined from the declaration itself, including nested fields.
  const triggers = choiceTriggers(machine, analysis.nodes)
  const facts = new FactTypes(machine, types, buildTypeRegistry(machine, declarations), triggers)
  checkEventDomains(
    machine,
    analysis.nodes,
    triggers,
    (node) => facts.invalidReads.add(node),
    accept,
  )
  const values = createValueChecks(machine, types, facts, accept)
  const entry = new StateEntry(values.context, types, accept)
  const initial = createInitialChecks(values, policy, entry)
  const rules = createRuleChecks(values)
  rules.checkRules(analysis)
  if (machine.typeDecls.some(isErrorDecl)) {
    for (const rule of machine.rulesets) {
      if (rule.domain && !rule.domain.events.some((r) => isEventsSection(r.ref?.$container)))
        continue
      if (rule.parameter) checkPublicTypes(rule.parameter, machine, accept)
      checkPublicTypes(rulesetReturnType(rule), machine, accept, rule)
    }
  }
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
  return types
}
