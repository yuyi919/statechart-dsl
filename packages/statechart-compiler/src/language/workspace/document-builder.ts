import type { CancellationToken } from "vscode-languageserver"
import {
  AstUtils,
  DefaultDocumentBuilder,
  DocumentState,
  Emitter,
  isOperationCancelled,
  OperationCancelled,
  URI,
  UriUtils,
  type AstNode,
  type BuildOptions,
  type LangiumDocument,
  type LangiumSharedCoreServices,
  type MaybePromise,
  type WorkspaceLock,
} from "langium"
import { isModel, type Model } from "../generated/ast.js"
import { indexModels } from "../module-symbols.js"
import { setModuleValidation } from "./validation.js"

function moduleKey(uri: URI): string {
  return UriUtils.dirname(uri).toString()
}

export class ModuleDocumentBuilder extends DefaultDocumentBuilder {
  private readonly workspaceLock: WorkspaceLock
  private buildNumber = 0

  constructor(services: LangiumSharedCoreServices) {
    super(services)
    this.workspaceLock = services.workspace.WorkspaceLock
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
  private readonly phaseComplete = new Emitter<
    DocumentState | { error: unknown; through: number }
  >()
  private lastRequest = 0
  private failure: { error: unknown } | undefined

  // Both build and update can fail before runCancelable, including in onUpdate.
  // Settle requests for the interrupted build even if no further edit arrives.
  private async runBuild(run: () => Promise<void>): Promise<void> {
    const build = ++this.buildNumber
    this.failure = undefined
    try {
      await run()
    } catch (error) {
      // A cancellation belongs only to requests already waiting when the
      // build stopped. New requests can arrive before the lock drains.
      const cancelled = isOperationCancelled(error)
      const through = this.lastRequest
      const failUnfinished = () => {
        if (this.buildNumber !== build) return
        if (!cancelled) this.failure = { error }
        this.phaseComplete.fire({ error, through })
      }
      // Enqueuing a second write cancels the first. A normal read runs
      // after queued writes, so only an interruption without a successor
      // rejects independent waiters. Never await this read inside a write.
      if (cancelled) void this.workspaceLock.read(failUnfinished)
      else failUnfinished()
      throw error
    }
  }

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
    if (this.failure) return Promise.reject(this.failure.error)
    return new Promise((resolve, reject) => {
      const request = ++this.lastRequest
      const ready = this.phaseComplete.event((completed) => {
        if (typeof completed === "number" ? completed < state : request > completed.through) return
        ready.dispose()
        cancelled.dispose()
        if (typeof completed === "number") resolve()
        else reject(completed.error)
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
    await this.runBuild(() => super.build([...batch], options, token))
  }

  override update(changed: URI[], deleted: URI[], token?: CancellationToken): Promise<void> {
    return this.runBuild(() => super.update(changed, deleted, token))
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
