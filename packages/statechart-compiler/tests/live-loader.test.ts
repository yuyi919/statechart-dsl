import { EmptyFileSystem } from "langium"
import { assert, expect, test, vi } from "vite-plus/test"
import * as browser from "../src/browser.js"
import * as services from "../src/language/statechart-module.js"
import * as live from "../src/runtime/live-rules.js"

test("live loads share services, isolate documents and release even rejected builds", async ({
  onTestFinished,
}) => {
  const runtime = services.createStatechartServices(EmptyFileSystem)
  const { LangiumDocuments: documents, DocumentBuilder: builder } = runtime.shared.workspace
  const factory = vi.spyOn(services, "createStatechartServices").mockReturnValue(runtime)
  const added = vi.spyOn(documents, "addDocument")
  onTestFinished(() => {
    vi.restoreAllMocks()
  })

  const source = "machine Test { ruleset read -> number { _ => 1 } }"
  const [good, bad] = await Promise.all([
    live.loadLiveRules(source),
    browser.loadLiveRules("machine {"),
  ])
  assert(good.ok && !bad.ok)
  expect(live.RuleStepLimitError).toBe(browser.RuleStepLimitError)
  expect(good.bundle.evaluateAll({ context: {} }, 0)).toMatchObject({
    ok: false,
    error: expect.stringContaining("maximum step budget"),
  })
  expect(() => good.bundle.evaluateRuleset("read", { context: {} }, 0)).toThrow(
    browser.RuleStepLimitError,
  )
  expect(documents.all.toArray()).toEqual([])

  const store = browser.createLiveRuleStore()
  const failure = new Error("build interrupted")
  vi.spyOn(builder, "build").mockRejectedValueOnce(failure)
  const rejected = store.apply(source)
  const recovered = store.apply(source)
  await expect(rejected).rejects.toBe(failure)
  await expect(recovered).resolves.toMatchObject({ ok: true, bundle: { version: 1 } })

  expect(factory).toHaveBeenCalledTimes(1)
  const directories = added.mock.calls.map(([doc]) => new URL(".", doc.uri.toString()).href)
  expect(new Set(directories).size).toBe(4)
  expect(documents.all.toArray()).toEqual([])
})
