import { workspace, type ExtensionContext } from "vscode"
import { LanguageClient, TransportKind } from "vscode-languageclient/node"

let client: LanguageClient | undefined

export async function activate(context: ExtensionContext) {
  const server = {
    module: context.asAbsolutePath("dist/server.mjs"),
    transport: TransportKind.ipc,
    options: { cwd: context.extensionPath },
  } as const
  // Langium dynamically registers its workspace watcher during initialization.
  client = new LanguageClient("statechart", "StateClause", server, {
    documentSelector: [{ language: "statechart", scheme: "file" }],
    middleware: {
      // The workspace index includes .sc files even when VS Code associates them
      // with another language. Only publish diagnostics for matching open buffers.
      handleDiagnostics(uri, diagnostics, next) {
        const document = workspace.textDocuments.find(
          (doc) => doc.uri.toString() === uri.toString(),
        )
        if (document?.languageId === "statechart" && uri.scheme === "file") next(uri, diagnostics)
      },
    },
  })
  context.subscriptions.push(
    workspace.onDidCloseTextDocument((document) => {
      if (document.languageId === "statechart") client?.diagnostics?.delete(document.uri)
    }),
  )
  await client.start()
}

export async function deactivate() {
  const active = client
  client = undefined
  await active?.dispose()
}
