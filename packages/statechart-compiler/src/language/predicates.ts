import { AstUtils, type ValidationAcceptor } from "langium"
import {
  isCallOrPathValue,
  isGuardsSection,
  type Machine,
  type PredicateDecl,
  type PureGuardCall,
  type RuleExpr,
} from "./generated/ast.js"
import { builtinPredicates, checkBuiltinPredicateName } from "./builtin-predicates.js"
import { resolveCall, visibleConstructor } from "./module-symbols.js"
import type { Scope, ValueChecks } from "./value-scope.js"

// Check the graph independently of type inference. A cycle behind a
// short-circuited operand is still a cycle in the declaration graph.
export function checkPredicates(
  values: ValueChecks,
  condition: (body: RuleExpr, scope: Scope) => void,
) {
  const { machine, accept, types } = values
  const names = new Set<string>()
  const visiting = new Set<PredicateDecl>()
  const done = new Set<PredicateDecl>()
  function visit(decl: PredicateDecl) {
    if (done.has(decl)) return
    if (!decl.body) return
    visiting.add(decl)
    for (const node of AstUtils.streamAllContents(decl.body)) {
      if (!isCallOrPathValue(node) || !node.isCall) continue
      const target = resolveCall(node)
      if (target?.kind !== "predicate") continue
      if (visiting.has(target.decl)) {
        const path = [...visiting, target.decl].map((p) => p.name).join(" -> ")
        accept("error", `Cyclic predicate calls: ${path}.`, {
          node,
          property: "path",
          code: "predicate-cycle",
        })
      } else visit(target.decl)
    }
    visiting.delete(decl)
    done.add(decl)
  }

  for (const node of machine.predicates) {
    checkBuiltinPredicateName(node, accept)
    if (names.has(node.name))
      accept("error", `Duplicate predicate '${node.name}'.`, {
        node,
        property: "name",
        code: "duplicate-predicate",
      })
    names.add(node.name)
    if (visibleConstructor(machine, node.name))
      accept("error", `Predicate '${node.name}' conflicts with a visible constructor.`, {
        node,
        property: "name",
        code: "predicate-constructor-conflict",
      })
    const local: Scope = new Map()
    for (const param of node.params) {
      if (local.has(param.name))
        accept("error", `Duplicate predicate parameter '${param.name}'.`, {
          node: param,
          property: "name",
          code: "duplicate-predicate-parameter",
        })
      local.set(param.name, types.resolve(param.type))
    }
    if (node.body) condition(node.body, local)
    visit(node)
  }
}

export function hostGuard(machine: Machine, name: string) {
  return machine.sections.some((s) => isGuardsSection(s) && s.guards.some((g) => g.name === name))
}

export function prefixMessage(name: string, called = false) {
  if (!called) return `Host guard '${name}' needs the 'guard' prefix. Write '[guard ${name}]'.`
  if (builtinPredicates.has(name))
    return `Ambiguous guard '${name}'. Write '[guard ${name}(...)]' for the host guard or rename it to enable the built-in predicate.`
  return `Host guard '${name}' needs the 'guard' prefix. Write '[guard ${name}(...)]' with its arguments, or rename the host guard to use a pure predicate here.`
}

export function requireExplicitHost(
  machine: Machine,
  node: PureGuardCall,
  accept: ValidationAcceptor,
) {
  if (!hostGuard(machine, node.path)) return false
  accept("error", prefixMessage(node.path, true), {
    node,
    property: "path",
    code: "explicit-host-guard",
  })
  return true
}
