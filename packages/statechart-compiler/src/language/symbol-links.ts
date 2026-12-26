import {
  AstUtils,
  CstUtils,
  GrammarUtils,
  isNamed,
  type AstNode,
  type CstNode,
  type LeafCstNode,
} from "langium"
import { isModel, isSection, isFactsSection } from "./generated/ast.js"

export function segments(node?: CstNode) {
  return node
    ? CstUtils.flattenCst(node)
        .filter((t) => !t.hidden && t.text !== ".")
        .toArray()
    : []
}

export function tokens(node: AstNode, property: string, index?: number) {
  return segments(GrammarUtils.findNodeForProperty(node.$cstNode, property, index))
}

// Identity is local to one immutable module snapshot. A reference is the leaf
// token, even when Langium stores a whole dotted path as a single property.
export class SymbolLinks {
  readonly targets = new Map<LeafCstNode, AstNode>()
  readonly occurrences = new Map<AstNode, LeafCstNode[]>()
  readonly blocked = new Set<AstNode>()
  readonly duplicates = new Set<AstNode>()
  private readonly scopes = new Map<object, Map<string, AstNode>>()

  declare(node: AstNode) {
    if (!isNamed(node) || !node.$container) return
    const parent = node.$container
    const exported = isModel(parent)
    const section = isSection(parent) || isFactsSection(parent)
    const owner = exported ? this : section ? parent.$container : parent
    const slot = exported ? "module" : section ? node.$type : node.$containerProperty
    const declarations = this.scopes.get(owner) ?? new Map<string, AstNode>()
    this.scopes.set(owner, declarations)
    const key = slot + ":" + node.name
    const other = declarations.get(key)
    if (other) {
      this.duplicates.add(other)
      this.duplicates.add(node)
    }
    declarations.set(key, node)
    this.add(tokens(node, "name")[0], node)
  }

  // Recovery may still resolve a path to the first or last declaration.
  // Its members are just as ambiguous as the duplicate owner itself.
  discardAmbiguous() {
    if (!this.duplicates.size) return
    for (const [target, leaves] of this.occurrences) {
      if (!AstUtils.hasContainerOfType(target, (node) => this.duplicates.has(node))) continue
      for (const leaf of leaves) this.targets.delete(leaf)
      this.occurrences.delete(target)
    }
  }

  add(leaf: LeafCstNode | undefined, target: AstNode | undefined) {
    if (!leaf || !target || this.targets.has(leaf)) return
    this.targets.set(leaf, target)
    const items = this.occurrences.get(target)
    if (items) items.push(leaf)
    else this.occurrences.set(target, [leaf])
  }

  // A union can reach the same declaration along several paths, or genuinely
  // different declarations. In the latter case neither may be renamed alone.
  unique(leaf: LeafCstNode | undefined, candidates: AstNode[]) {
    const distinct = new Set(candidates)
    if (distinct.size === 1) {
      this.add(leaf, candidates[0])
      return candidates[0]
    }
    for (const target of distinct) this.blocked.add(target)
  }
}
