import { DocumentState, EmptyFileSystem, OperationCancelled, URI } from "langium"
import { CancellationTokenSource } from "vscode-languageserver"
import { expect, test } from "vite-plus/test"
import { createStatechartServices } from "../../src/index.js"

function workspace() {
  const { shared } = createStatechartServices(EmptyFileSystem)
  const { DocumentBuilder, LangiumDocuments, LangiumDocumentFactory } = shared.workspace
  const doc = LangiumDocumentFactory.fromString(
    "machine M { initial Ready final Ready }",
    URI.parse("file:///editor/open.sc"),
  )
  LangiumDocuments.addDocument(doc)
  return { builder: DocumentBuilder, doc }
}

test.each([DocumentState.Parsed, DocumentState.IndexedReferences])(
  "workspace requests arriving during phase %i complete without another edit",
  async (phase) => {
    const { builder, doc } = workspace()
    const received: string[] = []
    const request = (name: string) => {
      void builder.waitUntil(phase).then(() => received.push(name))
    }
    request("before")
    builder.onBuildPhase(phase, async () => {
      // The second request arrives after Langium took its listener snapshot.
      request("during")
      await Promise.resolve()
      expect(received).toEqual([])
    })
    await builder.build([doc], { validation: true })
    expect(received).toEqual(["before", "during"])
    await builder.waitUntil(phase)
  },
)

test("cancelling one request leaves later phases and document waits independent", async () => {
  const { builder, doc } = workspace()
  const source = new CancellationTokenSource()
  const received: unknown[] = []
  builder.onBuildPhase(DocumentState.Parsed, async () => {
    void builder.waitUntil(DocumentState.Parsed, source.token).catch((err) => received.push(err))
    void builder.waitUntil(DocumentState.IndexedReferences).then(() => received.push("indexed"))
    source.cancel()
    expect(await builder.waitUntil(DocumentState.Parsed, doc.uri)).toEqual(doc.uri)
    expect(received).toEqual([OperationCancelled])
  })
  await builder.build([doc], { validation: true })
  expect(received).toEqual([OperationCancelled, "indexed"])
  source.dispose()
})

test("a failed phase does not release requests until a complete rebuild", async () => {
  const { builder, doc } = workspace()
  const phase = DocumentState.IndexedReferences
  const received: string[] = []
  void builder.waitUntil(phase).then(() => received.push("indexed"))
  const interrupted = builder.onBuildPhase(phase, () => {
    throw OperationCancelled
  })
  await expect(builder.build([doc])).rejects.toBe(OperationCancelled)
  expect(received).toEqual([])
  interrupted.dispose()
  await builder.build([doc])
  expect(received).toEqual(["indexed"])
})

test("an empty workspace advances pending requests without running document listeners", async () => {
  const { builder } = workspace()
  const phase = DocumentState.Parsed
  const received: string[] = []
  builder.onBuildPhase(phase, () => {
    received.push("documents")
  })
  void builder.waitUntil(phase).then(() => received.push("parsed"))
  await builder.build([])
  expect(received).toEqual(["parsed"])
})
