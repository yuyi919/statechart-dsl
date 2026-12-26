import {
  AstUtils,
  CstUtils,
  TextDocument,
  UriUtils,
  isNamed,
  type AstNode,
  type LangiumDocument,
  type NamedAstNode,
} from "langium"
import type { LangiumServices, LangiumSharedServices, RenameProvider } from "langium/lsp"
import type {
  CancellationToken,
  RenameParams,
  TextDocumentPositionParams,
  TextEdit,
  WorkspaceEdit,
} from "vscode-languageserver"
import { symbolsFor } from "./editor-symbols.js"
import { reservedTypes } from "../target-names.js"
import {
  isActionDecl,
  isActorDecl,
  isCallOrPathValue,
  isCompoundState,
  isDataDecl,
  isDelayDecl,
  isEventDecl,
  isFieldDecl,
  isGuardDecl,
  isMachine,
  isModel,
  isParam,
  isRegion,
  isRulesetDecl,
  isServiceDecl,
  isStateNode,
  isTopLevelDecl,
  isTypeAliasDecl,
  isVariantDecl,
  type Machine,
} from "./generated/ast.js"
import { getModuleSymbols, type ModuleSymbols } from "./module-symbols.js"
import type { SymbolLinks } from "./symbol-links.js"

// These conflicts are specific to the generated v6 surface. They need
// not be syntax errors, and must not require running a generator in the LSP.
function conflicts(target: NamedAstNode, name: string, module: ModuleSymbols, links: SymbolLinks) {
  if (
    isDataDecl(target) &&
    ["ctx", "event", "input"].includes(name) &&
    links.occurrences
      .get(target)
      ?.some(({ astNode }) => isCallOrPathValue(astNode) && !astNode.isCall)
  )
    return true
  if (isVariantDecl(target))
    return target.$container.variants.some(
      (v) => v !== target && (v.name === "is" + name || name === "is" + v.name),
    )
  if (isRulesetDecl(target))
    return target.$container.rulesets.some(
      (r) => r !== target && (r.name === name + "WithTrace" || name === r.name + "WithTrace"),
    )
  if (isParam(target) && isVariantDecl(target.$container)) return name === "_tag" || name === "_adt"
  if (isFieldDecl(target) || (isParam(target) && isCompoundState(target.$container)))
    return name === "__proto__"
  if (
    isStateNode(target) ||
    isRegion(target) ||
    isEventDecl(target) ||
    isActionDecl(target) ||
    isGuardDecl(target) ||
    isDelayDecl(target) ||
    isActorDecl(target)
  )
    return Object.hasOwn(Object.prototype, name)
  if (!isModel(target.$container)) return false
  if (isTopLevelDecl(target) && reservedTypes.has(name)) return true
  if (isTypeAliasDecl(target)) return false
  const exported = (m: Machine, machine: string, symbol: string) =>
    symbol === "implement" + machine ||
    symbol === "implement" + machine + "Effect" ||
    (symbol === "rules" + machine &&
      (m.rulesets.length > 0 || m.factsSections.some((f) => f.facts.length)))
  if (isMachine(target))
    return [...module.declarations, ...module.services].some(
      (d) => !isTypeAliasDecl(d) && exported(target, name, d.name),
    )
  return (
    (isTopLevelDecl(target) || isServiceDecl(target)) &&
    module.machines.some((m) => exported(m, m.name, name))
  )
}

export class StatechartRenameProvider implements RenameProvider {
  private versioned = false

  constructor(
    private readonly services: LangiumServices,
    private readonly preview: () => LangiumSharedServices["workspace"],
  ) {
    services.shared.lsp.LanguageServer.onInitialize(({ capabilities }) => {
      this.versioned = !!capabilities.workspace?.workspaceEdit?.documentChanges
    })
  }

  private select(doc: LangiumDocument, params: TextDocumentPositionParams) {
    if (doc.parseResult.lexerErrors.length || doc.parseResult.parserErrors.length) return
    const model = doc.parseResult.value
    if (
      !isModel(model) ||
      UriUtils.normalize(doc.uri) !== UriUtils.normalize(params.textDocument.uri)
    )
      return
    const leaf = CstUtils.findDeclarationNodeAtOffset(
      model.$cstNode,
      doc.textDocument.offsetAt(params.position),
      this.services.parser.GrammarConfig.nameRegexp,
    )
    if (!leaf) return
    const links = symbolsFor(model)
    const target = links?.targets.get(leaf)
    if (!links || !target || !isNamed(target) || links.blocked.has(target)) return
    return { leaf, links, target, module: getModuleSymbols(model) }
  }

  prepareRename(doc: LangiumDocument, params: TextDocumentPositionParams) {
    return this.select(doc, params)?.leaf.range
  }

  // A successful parse does not rule out capture. Compare both ends of
  // every link, including untouched references (e.g. a local state that
  // starts shadowing a root state). Addresses are independent of spelling.
  private preservesBindings(before: LangiumDocument, after: LangiumDocument, links: SymbolLinks) {
    const locator = this.services.workspace.AstNodeLocator
    const next = symbolsFor(after.parseResult.value)
    const root = before.parseResult.value.$cstNode
    const changed = after.parseResult.value.$cstNode
    if (!next || !root || !changed) return false
    const address = (target: AstNode) =>
      AstUtils.getDocument(target).uri.toString() + "#" + locator.getAstNodePath(target)
    const leaves = CstUtils.flattenCst(changed)[Symbol.iterator]()
    for (const leaf of CstUtils.flattenCst(root)) {
      const current = leaves.next()
      if (current.done || leaf.astNode.$type !== current.value.astNode.$type) return false
      const first = links.targets.get(leaf)
      const second = next.targets.get(current.value)
      if (!first || !second) {
        if (first !== second) return false
      } else if (
        address(first) !== address(second) ||
        (!links.blocked.has(first) && next.blocked.has(second))
      )
        return false
    }
    return !!leaves.next().done
  }

  async rename(
    doc: LangiumDocument,
    params: RenameParams,
    token?: CancellationToken,
  ): Promise<WorkspaceEdit | undefined> {
    const { newName } = params
    if (!/^[A-Za-z_]\w*$/.test(newName) || newName === "_") return
    const selection = this.select(doc, params)
    if (!selection) return
    const { links, target, module } = selection
    if (conflicts(target, newName, module, links)) return
    const { LangiumDocuments, TextDocuments } = this.services.shared.workspace
    // ModuleDocumentBuilder intentionally excludes recovering buffers.
    // Never return a partial rename when one may contain an omitted use.
    for (const sibling of LangiumDocuments.all) {
      if (!UriUtils.equals(UriUtils.dirname(doc.uri), UriUtils.dirname(sibling.uri))) continue
      const { lexerErrors, parserErrors } = sibling.parseResult
      if (
        (lexerErrors.length || parserErrors.length) &&
        this.services.parser.Lexer.tokenize(sibling.textDocument.getText()).tokens.some(
          (t) => t.image === target.name || t.image === newName,
        )
      )
        return
    }

    const changes = new Map<LangiumDocument, TextEdit[]>()
    for (const leaf of links.occurrences.get(target) ?? []) {
      const source = AstUtils.getDocument(leaf.astNode)
      const edits = changes.get(source) ?? []
      edits.push({ range: leaf.range, newText: newName })
      changes.set(source, edits)
    }

    // Validate an isolated copy of the current buffers. Nothing in the
    // editor's workspace, diagnostics or disk state changes during preview.
    const scratch = this.preview()
    const copies = module.models.map((model) => {
      const original = AstUtils.getDocument(model)
      const text = TextDocument.applyEdits(original.textDocument, changes.get(original) ?? [])
      const copy = scratch.LangiumDocumentFactory.fromString(text, original.uri)
      scratch.LangiumDocuments.addDocument(copy)
      return { original, copy, model, version: TextDocuments.get(original.uri)?.version ?? null }
    })
    await scratch.DocumentBuilder.build(
      copies.map((entry) => entry.copy),
      { validation: true },
      token,
    )
    const documentChanges = []
    for (const { original, copy, model, version } of copies) {
      const current = TextDocuments.get(original.uri)
      if (
        original.parseResult.value !== model ||
        getModuleSymbols(model) !== module ||
        (current?.version ?? null) !== version ||
        (current && current.getText() !== original.textDocument.getText()) ||
        model.$cstNode?.root.fullText !== original.textDocument.getText() ||
        copy.parseResult.lexerErrors.length ||
        copy.parseResult.parserErrors.length ||
        copy.diagnostics?.some(
          (d) =>
            d.severity === 1 &&
            !original.diagnostics?.some(
              (old) => old.severity === 1 && old.code === d.code && old.message === d.message,
            ),
        ) ||
        !this.preservesBindings(original, copy, links)
      )
        return
      const edits = changes.get(original)
      if (edits) {
        const uri = original === doc ? params.textDocument.uri : original.textDocument.uri
        documentChanges.push({ textDocument: { uri, version }, edits })
      }
    }
    if (this.versioned) return { documentChanges }
    return {
      changes: Object.fromEntries(documentChanges.map((c) => [c.textDocument.uri, c.edits])),
    }
  }
}
