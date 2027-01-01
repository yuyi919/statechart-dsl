import { DocumentState, EmptyFileSystem } from "langium"
import { expect, test } from "vite-plus/test"
import {
  createLiveMachineStore,
  createLiveRuleStore,
  loadLiveMachine,
  loadLiveRules,
  simulateStatechartSource,
  testStatechartSource,
  validateStatechartSource,
} from "../../src/browser.js"
import { createStatechartServices } from "../../src/index.js"
import { sourceServices } from "../../src/language/workspace/temporary-document.js"
import { collectCoverage } from "../../src/runtime/grammar-coverage.js"

const source = (state: string) => `machine M { initial ${state} final ${state} }`

test("simultaneous direct loads, replays and independent stores serialize per workspace", async () => {
  const { DocumentBuilder, LangiumDocuments, IndexManager } = sourceServices().shared.workspace
  const counts: number[] = []
  const listener = DocumentBuilder.onBuildPhase(DocumentState.Parsed, () => {
    counts.push(LangiumDocuments.all.toArray().length)
  })
  try {
    const stores = [createLiveMachineStore(), createLiveMachineStore()]
    const results = await Promise.all([
      loadLiveMachine(source("One")),
      simulateStatechartSource(source("Two")),
      testStatechartSource(source("Three"), { initial: { state: "Three", calls: [] }, steps: [] }),
      loadLiveRules(source("Four")),
      createLiveRuleStore().apply(source("Five")),
      ...stores.map((store, i) => store.apply(source("Final" + i))),
      validateStatechartSource("machine Broken {"),
    ])
    expect(results.map((r) => r.ok)).toEqual([true, true, true, true, true, true, true, false])
    expect(results[1]).toMatchObject({ trace: [{ state: "Two" }] })
    expect(stores.map((store) => store.getCurrent()?.source)).toEqual([
      source("Final0"),
      source("Final1"),
    ])
    expect(counts).toEqual(results.map(() => 1))
    expect(LangiumDocuments.all.toArray()).toEqual([])
    expect(IndexManager.allElements().toArray()).toEqual([])
  } finally {
    listener.dispose()
  }
})

test("a failed temporary build clears documents and indexes before the next request", async () => {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  const { DocumentBuilder, LangiumDocuments, IndexManager } = shared.workspace
  const fault = new Error("interrupted index")
  const counts: number[] = []
  const listener = DocumentBuilder.onBuildPhase(DocumentState.IndexedReferences, () => {
    counts.push(LangiumDocuments.all.toArray().length)
    if (counts.length === 1) throw fault
  })
  const submit = (name: string) => collectCoverage([{ name, source: source(name) }], Statechart)
  const [failed, success] = await Promise.allSettled([submit("First"), submit("Next")])
  listener.dispose()
  expect(failed).toMatchObject({ status: "rejected", reason: fault })
  expect(success).toMatchObject({
    status: "fulfilled",
    value: { perFile: [{ name: "Next", ok: true }] },
  })
  expect(counts).toEqual([1, 1])
  expect(LangiumDocuments.all.toArray()).toEqual([])
  expect(IndexManager.allElements().toArray()).toEqual([])
})

test("simultaneous build and cleanup failures retain both causes and release the queue", async () => {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  const { DocumentBuilder, LangiumDocuments } = shared.workspace
  const build = new Error("build failed")
  const cleanup = new Error("cleanup failed")
  const listener = DocumentBuilder.onUpdate((_, deleted) => {
    throw deleted.length ? cleanup : build
  })
  const run = () => collectCoverage([{ name: "test", source: source("Start") }], Statechart)
  try {
    await expect(run()).rejects.toMatchObject({ cause: build, errors: [build, cleanup] })
  } finally {
    listener.dispose()
  }
  expect(LangiumDocuments.all.toArray()).toEqual([])
  expect((await run()).perFile[0]?.ok).toBe(true)
})
