import { URI, UriUtils, type LangiumDocument } from "langium"
import type { LangiumServices, LangiumSharedServices } from "langium/lsp"
import type { CancellationToken, Diagnostic, TextEdit } from "vscode-languageserver"
import {
  changedSpans,
  preservesBindings,
  previewEdits,
  shiftedOffset,
  type ChangedSpan,
} from "./editor-preview.js"
import { isModel } from "./generated/ast.js"
import { getModuleSymbols } from "./module-symbols.js"
import { hasModuleValidation } from "./workspace/validation.js"
import { missingSeparator } from "./statechart-document-validator.js"

type Workspace = LangiumSharedServices["workspace"]

// Building the grammar for every lightbulb request can outlive the request.
// Keep at most one idle parser. Concurrent requests never share a workspace.
export class QuickFixWorkspace {
  private idle: Workspace | undefined

  constructor(private readonly create: () => Workspace) {}

  take() {
    const scratch = this.idle ?? this.create()
    this.idle = undefined
    return scratch
  }

  async release(scratch: Workspace) {
    // The builder removes the documents, indexes and validation state.
    // A failed or cancelled build never returns to the idle slot.
    const uris = scratch.LangiumDocuments.all.map((d) => d.uri).toArray()
    await scratch.DocumentBuilder.update([], uris)
    this.idle ??= scratch
  }
}

// An identical message elsewhere must not mask an error at a new site.
function safeDiagnostics(
  before: LangiumDocument,
  after: LangiumDocument,
  issue: Diagnostic,
  spans: ChangedSpan[],
) {
  const remaining = before.diagnostics?.filter((d) => d !== issue) ?? []
  for (const d of after.diagnostics ?? []) {
    if (d.severity !== 1 && d.code !== issue.code) continue
    const index = remaining.findIndex(
      (old) =>
        old.code === d.code &&
        old.severity === d.severity &&
        old.message === d.message &&
        shiftedOffset(before.textDocument.offsetAt(old.range.start), spans) ===
          after.textDocument.offsetAt(d.range.start) &&
        shiftedOffset(before.textDocument.offsetAt(old.range.end), spans) ===
          after.textDocument.offsetAt(d.range.end),
    )
    if (index < 0) return false
    remaining.splice(index, 1)
  }
  return true
}

export function quickFixPreview(
  services: LangiumServices,
  doc: LangiumDocument,
  preview: QuickFixWorkspace,
  syntaxOnly: boolean,
  token?: CancellationToken,
) {
  const { LangiumDocuments, TextDocuments } = services.shared.workspace
  const directory = UriUtils.dirname(doc.uri)
  const sameFolder = (uri: URI) =>
    UriUtils.equals(UriUtils.dirname(uri), directory) &&
    (uri.path.endsWith(".sc") || UriUtils.equals(doc.uri, uri))
  // Recovery documents are deliberately omitted from the symbol table.
  // Include them in this check, as well as any newly opened, unindexed buffers.
  const relevant = (other: LangiumDocument) => {
    if (!sameFolder(other.uri)) return false
    // VS Code also indexes .sc files associated with other languages. An
    // isolated disk file without a single declaration cannot affect a
    // keyword/pipe migration. Never ignore an open StateClause buffer.
    const { value, parserErrors, lexerErrors } = other.parseResult
    return !(
      syntaxOnly &&
      other !== doc &&
      !TextDocuments.get(other.uri) &&
      (parserErrors.length || lexerErrors.length) &&
      isModel(value) &&
      !value.machines.length &&
      !value.declarations.length &&
      !value.services.length
    )
  }
  const originals = LangiumDocuments.all.filter(relevant).toArray()
  if (!originals.includes(doc)) return
  const snapshots = originals.map((original) => {
    const { value } = original.parseResult
    return {
      original,
      value,
      module: isModel(value) && getModuleSymbols(value),
      version: TextDocuments.get(original.uri)?.version,
      source: original.textDocument.getText(),
    }
  })
  function current() {
    if (
      token?.isCancellationRequested ||
      LangiumDocuments.all.filter(relevant).count() !== originals.length
    )
      return false
    for (const buffer of TextDocuments.all()) {
      const uri = URI.parse(buffer.uri)
      if (sameFolder(uri) && !LangiumDocuments.hasDocument(uri)) return false
    }
    for (const { original, value, module, version, source } of snapshots) {
      const { lexerErrors, parserErrors } = original.parseResult
      const live = TextDocuments.get(original.uri)
      if (
        !isModel(value) ||
        original.parseResult.value !== value ||
        LangiumDocuments.getDocument(original.uri) !== original ||
        !hasModuleValidation(original) ||
        lexerErrors.length ||
        (original !== doc && parserErrors.length) ||
        getModuleSymbols(value) !== module ||
        value.$cstNode?.root.fullText !== source ||
        original.textDocument.getText() !== source ||
        live?.version !== version ||
        (live && (live.getText() !== source || live.version !== original.textDocument.version))
      )
        return false
    }
    return true
  }

  async function allows(issue: Diagnostic, edits: TextEdit[], otherSeparators = false) {
    if (!current()) return false
    const spans = changedSpans(doc.textDocument, edits)
    const scratch = preview.take()
    const copies = await previewEdits(scratch, snapshots, new Map([[doc, edits]]), token)
    const valid =
      current() &&
      copies.every(({ original, copy }) => {
        if (!hasModuleValidation(copy) || copy.parseResult.lexerErrors.length) return false
        const changed = original === doc ? spans : []
        if (copy.parseResult.parserErrors.length) {
          if (!otherSeparators || original !== doc) return false
          // The remaining syntax errors must still have a complete recovery
          // proof. safeDiagnostics also checks their translated locations.
          const pipes = copy.diagnostics?.filter((d) => d.code === missingSeparator)
          if (!pipes?.length || !pipes.every((d) => d.data?.canInsertSeparator)) return false
        }
        return (
          safeDiagnostics(original, copy, issue, changed) &&
          preservesBindings(services.workspace.AstNodeLocator, original, copy, changed)
        )
      })
    await preview.release(scratch)
    return valid && current()
  }
  if (current()) return { current, allows }
}
