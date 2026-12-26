#!/usr/bin/env node
import { startLanguageServer, WorkspaceState } from "langium/lsp"
import { NodeFileSystem } from "langium/node"
import { createConnection, ProposedFeatures } from "vscode-languageserver/node"
import { createStatechartServices } from "./statechart-module.js"

const connection = createConnection(ProposedFeatures.all)
const { shared } = createStatechartServices({ connection, ...NodeFileSystem })
// All cross-file editor features need the same module snapshot as rename.
startLanguageServer(shared, {
  CompletionProvider: WorkspaceState.IndexedReferences,
  DefinitionProvider: WorkspaceState.IndexedReferences,
  SemanticTokenProvider: WorkspaceState.IndexedReferences,
  HoverProvider: WorkspaceState.IndexedReferences,
})
