import { URI, UriUtils } from "langium"
import { NodeFileSystem } from "langium/node"
import type { Connection, Diagnostic, PublishDiagnosticsParams } from "vscode-languageserver"
import { createStatechartServices } from "../language/statechart-module.js"
import { hasModuleValidation } from "../language/workspace/validation.js"
import { parseAndValidateDocument } from "../runtime/agent-tools.js"
import type { StaticHostContract } from "../runtime/contracts/data.js"
import { folderFor, readFolderContracts, section, type FolderContracts } from "./configuration.js"

function configurationError(message: string): Diagnostic {
  return {
    severity: 1,
    source: "statechart",
    code: "host-contract-config",
    message,
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
  }
}

async function admission(text: string, contract: StaticHostContract): Promise<Diagnostic[]> {
  // Host admission requires an independent source even if a sibling happens
  // to export a missing type. Warnings already belong to the module validator.
  // This is the static phase shared with validateStatechartSource. Keeping
  // replay out of the server also avoids loading an execution target.
  const result = await parseAndValidateDocument(text, { contract })
  return result.diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => ({
      source: "statechart",
      severity: 1,
      ...(d.code !== undefined && { code: d.code }),
      message: d.message,
      range: {
        start: { line: d.line - 1, character: d.column - 1 },
        end: { line: d.endLine - 1, character: d.endColumn - 1 },
      },
    }))
}

// Compose the outgoing publication once, leaving Langium's module diagnostics
// untouched for quick fixes. Neither a client request nor a second, isolated
// validation holds the workspace write lock.
export function createServerServices(connection: Connection) {
  const roots = new Map<string, URI>()
  const settings = new Map<string, Promise<FolderContracts>>()
  const pending = new Map<string, symbol>()
  let configured = false

  const services = createStatechartServices({
    ...NodeFileSystem,
    connection: {
      ...connection,
      sendDiagnostics: publish,
      onDidChangeConfiguration: (handler) =>
        connection.onDidChangeConfiguration((change) => {
          // Settings may be null or unscoped even for a folder-specific edit.
          refresh()
          return handler(change)
        }),
    },
  })
  const { TextDocuments, LangiumDocuments } = services.shared.workspace
  const { LanguageServer } = services.shared.lsp

  LanguageServer.onInitialize((params) => {
    configured = params.capabilities.workspace?.configuration === true
    if (!configured) return
    const folders = params.workspaceFolders ?? (params.rootUri ? [{ uri: params.rootUri }] : [])
    for (const { uri } of folders) roots.set(UriUtils.normalize(uri), URI.parse(uri))
    if (params.capabilities.workspace?.workspaceFolders) {
      LanguageServer.onInitialized(() => {
        connection.workspace.onDidChangeWorkspaceFolders(({ added, removed }) => {
          for (const { uri } of removed) roots.delete(UriUtils.normalize(uri))
          for (const { uri } of added) roots.set(UriUtils.normalize(uri), URI.parse(uri))
          refresh()
        })
      })
    }
  })
  TextDocuments.onDidChangeContent(({ document }) =>
    pending.delete(UriUtils.normalize(document.uri)),
  )
  TextDocuments.onDidClose(({ document }) => pending.delete(UriUtils.normalize(document.uri)))

  function refresh() {
    if (!configured) return
    settings.clear()
    pending.clear()
    for (const text of TextDocuments.all()) {
      const doc = LangiumDocuments.getDocument(URI.parse(text.uri))
      if (doc?.diagnostics && hasModuleValidation(doc))
        void publish({ uri: doc.uri.toString(), diagnostics: doc.diagnostics })
    }
  }

  function load(scopeUri: string) {
    let request = settings.get(scopeUri)
    if (!request) {
      request = connection.workspace
        .getConfiguration({ section, scopeUri })
        .then(readFolderContracts)
      settings.set(scopeUri, request)
      // A transport failure must not poison future edits. A late rejection
      // from a previous folder set must not evict a newer response either.
      void request.catch(() => {
        if (settings.get(scopeUri) === request) settings.delete(scopeUri)
      })
    }
    return request
  }

  async function publish(params: PublishDiagnosticsParams) {
    const { uri, diagnostics } = params
    pending.delete(uri)
    const buffer = TextDocuments.get(uri)
    if (!configured || !buffer) return connection.sendDiagnostics(params)
    const doc = LangiumDocuments.getDocument(URI.parse(uri))
    if (!doc) return connection.sendDiagnostics(params)
    const text = buffer.getText()
    if (doc.parseResult.value.$cstNode?.root.fullText !== text) return
    const version = buffer.version
    const folder = folderFor(doc.uri, roots.values())
    if (!folder) return connection.sendDiagnostics({ ...params, version })

    // Identity also distinguishes close/reopen at the same version and
    // overlapping configuration requests for an unchanged buffer.
    const job = Symbol()
    pending.set(uri, job)
    const extra: Diagnostic[] = []
    try {
      const { files, errors } = await load(folder.scopeUri)
      if (pending.get(uri) !== job) return
      extra.push(...errors.map(configurationError))
      const contract = files.get(folder.file)
      if (typeof contract === "string") extra.push(configurationError(contract))
      else if (contract && !diagnostics.some((d) => d.severity === 1))
        extra.push(...(await admission(text, contract)))
    } catch {
      extra.push(configurationError(`Could not read or validate ${section} for '${folder.file}'.`))
    }
    if (pending.get(uri) !== job) return
    pending.delete(uri)
    return connection.sendDiagnostics({ uri, version, diagnostics: [...diagnostics, ...extra] })
  }

  return services
}
