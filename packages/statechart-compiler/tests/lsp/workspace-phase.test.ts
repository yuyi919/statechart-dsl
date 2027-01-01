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
  return { builder: DocumentBuilder, doc, lock: shared.workspace.WorkspaceLock }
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

test.each([OperationCancelled, new Error("index failed")])(
  "a failed phase rejects outstanding requests and a later build recovers (%s)",
  async (reason) => {
    const { builder, doc } = workspace()
    const phase = DocumentState.IndexedReferences
    const received: unknown[] = []
    const wait = () => {
      void builder.waitUntil(phase).then(
        () => received.push("indexed"),
        (err) => received.push(err),
      )
    }
    wait()
    const interrupted = builder.onBuildPhase(phase, () => {
      wait()
      throw reason
    })
    await expect(builder.build([doc])).rejects.toBe(reason)
    expect(received).toEqual([reason, reason])
    await builder.waitUntil(DocumentState.Parsed)
    if (reason !== OperationCancelled) await expect(builder.waitUntil(phase)).rejects.toBe(reason)
    interrupted.dispose()
    const next = builder.build([doc])
    wait()
    await next
    expect(received).toEqual([reason, reason, "indexed"])
  },
)

test.each(["build", "update"])(
  "an early %s failure settles waits before the first phase",
  async (kind) => {
    const { builder, doc } = workspace()
    const reason = new Error("update failed")
    const errors: unknown[] = []
    void builder.waitUntil(DocumentState.Parsed).catch((err) => errors.push(err))
    const listener = builder.onUpdate(() => {
      throw reason
    })
    const attempt = kind === "build" ? builder.build([doc]) : builder.update([], [])
    await expect(attempt).rejects.toBe(reason)
    expect(errors).toEqual([reason])
    listener.dispose()
    await builder.build([doc])
    await builder.waitUntil(DocumentState.Parsed)
  },
)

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

test("cancelling the build token releases independent waiters even without a second edit", async () => {
  const { builder, doc } = workspace()
  const build = new CancellationTokenSource()
  const request = new CancellationTokenSource()
  const errors: unknown[] = []
  const listener = builder.onBuildPhase(DocumentState.Parsed, () => {
    void builder
      .waitUntil(DocumentState.Validated, request.token)
      .catch((error) => errors.push(error))
    build.cancel()
  })
  try {
    await expect(builder.build([doc], { validation: true }, build.token)).rejects.toBe(
      OperationCancelled,
    )
    expect(request.token.isCancellationRequested).toBe(false)
    expect(errors).toEqual([OperationCancelled])
  } finally {
    listener.dispose()
    build.dispose()
    request.dispose()
  }
  const next = builder.waitUntil(DocumentState.Validated)
  await Promise.all([next, builder.build([doc], { validation: true })])
})

test("requests arriving after a cancelled write never inherit its deferred cancellation", async () => {
  const { builder, doc, lock } = workspace()
  const received: unknown[] = []
  const wait = (name: string) =>
    builder.waitUntil(DocumentState.Parsed).then(
      () => received.push(name),
      (error) => received.push(error),
    )
  const first = wait("first")
  const edit = builder.onUpdate(() => lock.cancelWrite())
  await lock.write((token) => builder.update([], [], token))
  edit.dispose()
  // The previous write has settled but its normal-priority read is still queued.
  const early = wait("before drain")
  await lock.read(() => {})
  await first
  const late = wait("after drain")
  await lock.read(() => {})
  expect(received).toEqual([OperationCancelled])
  await lock.write((token) => builder.build([doc], {}, token))
  await Promise.all([early, late])
  expect(received).toEqual([OperationCancelled, "before drain", "after drain"])
})

test.each([true, false])(
  "a cancelled write only transfers its waiters to a queued replacement (%s)",
  async (replace) => {
    const { builder, doc, lock } = workspace()
    const received: unknown[] = []
    const request = new CancellationTokenSource()
    let next: Promise<void> | undefined
    const edit = builder.onUpdate(() => {
      edit.dispose()
      // Two didOpen notifications may queue writes before the first one has parsed.
      void builder.waitUntil(DocumentState.Parsed).then(
        () => received.push("parsed"),
        (error) => received.push(error),
      )
      void builder
        .waitUntil(DocumentState.Validated, request.token)
        .catch((error) => received.push(error))
      if (replace) {
        next = lock.write((token) => builder.build([doc], { validation: true }, token))
      } else {
        lock.cancelWrite()
      }
      request.cancel()
    })
    await lock.write((token) => builder.update([], [], token))
    await next
    await lock.read(() => {})
    expect(received).toEqual([OperationCancelled, replace ? "parsed" : OperationCancelled])
    request.dispose()
  },
)
