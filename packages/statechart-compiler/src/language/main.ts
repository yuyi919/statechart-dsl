#!/usr/bin/env node
import { startLanguageServer, WorkspaceState } from "langium/lsp"
import { createConnection, ProposedFeatures } from "vscode-languageserver/node"
import { createServerServices } from "../lsp/host-contracts.js"

const connection = createConnection(ProposedFeatures.all)
const { shared } = createServerServices(connection)
// All cross-file editor features need the same module snapshot as rename.
startLanguageServer(shared, {
  // didOpen may still be discovering siblings. Both syntax-only requests
  // can arrive before the builder has registered the new URI.
  Formatter: WorkspaceState.Parsed,
  DocumentSymbolProvider: WorkspaceState.Parsed,
  CompletionProvider: WorkspaceState.IndexedReferences,
  DefinitionProvider: WorkspaceState.IndexedReferences,
  SemanticTokenProvider: WorkspaceState.IndexedReferences,
  HoverProvider: WorkspaceState.IndexedReferences,
})
