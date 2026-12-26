#!/usr/bin/env node
import { startLanguageServer, WorkspaceState } from "langium/lsp"
import { NodeFileSystem } from "langium/node"
import { createConnection, ProposedFeatures } from "vscode-languageserver/node"
import { createStatechartServices } from "./statechart-module.js"

const connection = createConnection(ProposedFeatures.all)
const { shared } = createStatechartServices({ connection, ...NodeFileSystem })
// Cross-file signatures and tokens read the same module snapshot as rename.
startLanguageServer(shared, {
  SemanticTokenProvider: WorkspaceState.IndexedReferences,
  HoverProvider: WorkspaceState.IndexedReferences,
})
