import type { CancellationToken } from "vscode-languageserver"
import {
  AstUtils,
  DefaultDocumentBuilder,
  DocumentState,
  Emitter,
  OperationCancelled,
  URI,
  UriUtils,
  type AstNode,
  type BuildOptions,
  type LangiumDocument,
  type LangiumSharedCoreServices,
  type MaybePromise,
} from "langium"
import { isModel, type Model } from "../generated/ast.js"
import { indexModels } from "../module-symbols.js"
import { setModuleValidation } from "./validation.js"

function moduleKey(uri: URI): string {
  return UriUtils.dirname(uri).toString()
}

export class ModuleDocumentBuilder extends DefaultDocumentBuilder {
  constructor(services: LangiumSharedCoreServices) {
    super(services)
    this.onBuildPhase(DocumentState.IndexedReferences, (documents) => {
      const groups = new Map<string, Model[]>()
      for (const doc of documents) groups.set(moduleKey(doc.uri), [])
      if (!groups.size) return
      for (const doc of this.langiumDocuments.all) {
        const group = groups.get(moduleKey(doc.uri))
        const { value, lexerErrors, parserErrors } = doc.parseResult
        if (!group || !isModel(value)) continue
        // Recovery nodes from incomplete buffers must not become exports.
        if (lexerErrors.length || parserErrors.length) indexModels([value])
        else group.push(value)
      }
      for (const models of groups.values()) {
        indexModels(
          models.sort((a, b) => {
            const left = AstUtils.getDocument(a).uri.toString()
            const right = AstUtils.getDocument(b).uri.toString()
            return left < right ? -1 : left > right ? 1 : 0
          }),
        )
      }
    })
  }

  // Langium 4.5 snapshots onBuildPhase listeners before awaiting them, then
  // publishes currentState. A wait registered in that gap misses this build.
  // Signal workspace requests only after publication, including empty batches.
  private readonly phaseComplete = new Emitter<DocumentState>()

  protected override async runCancelable(
    documents: LangiumDocument[],
    state: DocumentState,
    token: CancellationToken,
    processDocument: (document: LangiumDocument) => MaybePromise<unknown>,
  ): Promise<void> {
    await super.runCancelable(documents, state, token, processDocument)
    this.phaseComplete.fire(state)
  }

  protected override awaitBuilderState(
    state: DocumentState,
    token: CancellationToken,
  ): Promise<void> {
    if (this.currentState >= state || token.isCancellationRequested)
      return super.awaitBuilderState(state, token)
    return new Promise((resolve, reject) => {
      const ready = this.phaseComplete.event((completed) => {
        if (completed < state) return
        ready.dispose()
        cancelled.dispose()
        resolve()
      })
      const cancelled = token.onCancellationRequested(() => {
        ready.dispose()
        cancelled.dispose()
        reject(OperationCancelled)
      })
    })
  }

  protected override async validate(doc: LangiumDocument, token: CancellationToken): Promise<void> {
    setModuleValidation(doc, false)
    await super.validate(doc, token)
    if (!this.resultsAreIncomplete(doc, { validation: { categories: ["built-in", "fast"] } })) {
      setModuleValidation(doc, true)
    }
  }

  override async build<T extends AstNode>(
    documents: LangiumDocument<T>[],
    options?: BuildOptions,
    token?: CancellationToken,
  ): Promise<void> {
    const dirs = new Set(documents.map((doc) => moduleKey(doc.uri)))
    const batch = new Set<LangiumDocument>(documents)
    for (const doc of this.langiumDocuments.all) if (dirs.has(moduleKey(doc.uri))) batch.add(doc)
    await super.build([...batch], options, token)
  }

  // NamedTypeRef and constructor paths are strings, not Langium references.
  // A new export can satisfy a previously unresolved name anywhere in this module.
  protected override shouldRelink(doc: LangiumDocument, changed: Set<string>): boolean {
    const dir = moduleKey(doc.uri)
    for (const uri of changed) if (moduleKey(URI.parse(uri)) === dir) return true
    return super.shouldRelink(doc, changed)
  }

  // Language clients can open a file without supplying workspace folders.
  protected override async findChangedUris(uri: URI): Promise<URI[]> {
    const changed = await super.findChangedUris(uri)
    if (
      uri.scheme === "file" &&
      uri.path.endsWith(".sc") &&
      !this.langiumDocuments.hasDocument(uri)
    ) {
      const directory = UriUtils.dirname(uri)
      if (await this.fileSystemProvider.exists(directory)) {
        for (const entry of await this.fileSystemProvider.readDirectory(directory)) {
          if (
            entry.isFile &&
            entry.uri.path.endsWith(".sc") &&
            !UriUtils.equals(entry.uri, uri) &&
            !this.langiumDocuments.hasDocument(entry.uri)
          )
            changed.push(entry.uri)
        }
      }
    }
    return changed
  }
}
