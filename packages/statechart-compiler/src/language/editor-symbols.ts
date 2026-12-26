import {
  AstUtils,
  CstUtils,
  DefaultReferences,
  isLeafCstNode,
  isReference,
  stream,
  UriUtils,
  type AstNode,
  type CstNode,
  type FindReferencesOptions,
  type ReferenceDescription,
} from "langium"
import { DefaultDefinitionProvider } from "langium/lsp"
import {
  isActionDecl,
  isActorDecl,
  isAfterTransition,
  isAssignment,
  isChildInput,
  isChoiceState,
  isConstructorPattern,
  isDelaysSection,
  isInvoke,
  isMachine,
  isModel,
  isNamedTypeRef,
  isParam,
  isParallelState,
  isRecordPatternField,
  isServiceDecl,
  isStateNode,
  type Machine,
} from "./generated/ast.js"
import { SymbolTypes } from "./symbol-types.js"
import { ValueSymbols } from "./value-symbols.js"
import { bindingName } from "./constructors.js"
import { getModuleSymbols, typeDeclaration, type ModuleSymbols } from "./module-symbols.js"
import { lineage } from "./state-entry.js"
import { getDirectChildStates } from "./statechart-scope.js"
import { segments, SymbolLinks, tokens } from "./symbol-links.js"

const snapshots = new WeakMap<ModuleSymbols, SymbolLinks>()

function nativeLinks(node: AstNode, links: SymbolLinks) {
  for (const { reference, property } of AstUtils.streamReferences(node)) {
    if (!isReference(reference)) continue
    const target = reference.ref
    const path = segments(reference.$refNode)
    if (!target) {
      // In Flow.Missing, Flow can still be a valid qualifier. Allow
      // navigation, but never issue a partial rename of a broken path.
      if (property !== "target" || path.length < 2) continue
      let parent: AstNode | undefined = AstUtils.getContainerOfType(node, isMachine)
      for (const leaf of path.slice(0, -1)) {
        if (!parent) break
        const children = isParallelState(parent) ? parent.regions : getDirectChildStates(parent)
        parent = links.unique(
          leaf,
          children.filter((c) => c.name === leaf.text),
        )
        if (parent) links.blocked.add(parent)
      }
      continue
    }
    // ScopeProvider already resolved the full target. Project that identity
    // back onto its ancestors, including regions, without guessing by name.
    const owners = isStateNode(target) ? lineage(target) : [target]
    path.reverse().forEach((leaf, i) => links.add(leaf, owners[i]))
  }
}

function machineLinks(machine: Machine, module: ModuleSymbols, links: SymbolLinks) {
  const values = new ValueSymbols(machine, links)
  for (const node of AstUtils.streamAllContents(machine)) {
    if (isInvoke(node) && node.child) {
      const children = module.byName.get(node.child)
      const child = children?.[0]
      if (children?.length !== 1 || !isMachine(child)) continue
      links.add(tokens(node, "child")[0], child)
      values.childInputs(node, child)
    } else if (isChoiceState(node) && !node.selector.includes(".")) {
      links.unique(
        tokens(node, "selector")[0],
        machine.rulesets.filter((r) => r.name === node.selector),
      )
    } else if (isAfterTransition(node)) {
      const delays = machine.sections.filter(isDelaysSection).flatMap((s) => s.delays)
      links.unique(
        tokens(node, "delay")[0],
        delays.filter((d) => d.name === node.delay),
      )
    } else if (isActorDecl(node) || isActionDecl(node)) {
      node.requirements.forEach((name, i) => {
        const entries = module.byName.get(name)
        if (entries?.length === 1 && isServiceDecl(entries[0]))
          links.add(tokens(node, "requirements", i)[0], entries[0])
      })
    } else values.visit(node)
  }
}

function collect(module: ModuleSymbols) {
  const links = new SymbolLinks()
  const shared = new SymbolTypes(new Map(module.declarations.map((d) => [d.name, d])))
  for (const model of module.models) {
    const { parserErrors, lexerErrors } = AstUtils.getDocument(model).parseResult
    for (const node of AstUtils.streamAllContents(model)) {
      nativeLinks(node, links)
      if (isNamedTypeRef(node)) {
        links.add(tokens(node, "name")[0], typeDeclaration(node))
        if (!AstUtils.hasContainerOfType(node, isMachine)) shared.protectKeys(node, links)
      } else if (
        !isAssignment(node) &&
        !isChildInput(node) &&
        !isRecordPatternField(node) &&
        (!isConstructorPattern(node) || bindingName(node)) &&
        !(isParam(node) && node.$containerProperty === "refinements")
      )
        links.declare(node)
    }
    // The document builder isolates recovery trees. Keep working native
    // links but avoid interpreting incomplete values or exposing exports.
    if (!parserErrors.length && !lexerErrors.length)
      for (const machine of model.machines) machineLinks(machine, module, links)
  }
  links.discardAmbiguous()
  return links
}

export function symbolsFor(node: AstNode) {
  const model = AstUtils.getContainerOfType(node, isModel)
  if (!model) return
  const module = getModuleSymbols(model)
  let index = snapshots.get(module)
  if (!index) {
    index = collect(module)
    snapshots.set(module, index)
  }
  return index
}

export class StatechartReferences extends DefaultReferences {
  override findDeclarations(source: CstNode) {
    const leaf = isLeafCstNode(source) ? source : segments(source).at(-1)
    const target = leaf && symbolsFor(leaf.astNode)?.targets.get(leaf)
    return target ? [target] : []
  }

  override findReferences(target: AstNode, options: FindReferencesOptions) {
    const targetUri = AstUtils.getDocument(target).uri
    const targetPath = this.nodeLocator.getAstNodePath(target)
    const references: ReferenceDescription[] = []
    for (const leaf of symbolsFor(target)?.occurrences.get(target) ?? []) {
      if (!options.includeDeclaration && leaf.astNode === target) continue
      const sourceUri = AstUtils.getDocument(leaf.astNode).uri
      if (options.documentUri && !UriUtils.equals(sourceUri, options.documentUri)) continue
      references.push({
        sourceUri,
        sourcePath: this.nodeLocator.getAstNodePath(leaf.astNode),
        targetUri,
        targetPath,
        segment: CstUtils.toDocumentSegment(leaf),
        local: UriUtils.equals(sourceUri, targetUri),
      })
    }
    return stream(references)
  }
}

// Langium normally highlights the entire datatype rule, e.g. Flow.Pending.
export class StatechartDefinitionProvider extends DefaultDefinitionProvider {
  protected override findLinks(source: CstNode) {
    return super.findLinks(source).map((link) => ({ ...link, source }))
  }
}
