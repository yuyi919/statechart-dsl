import { assert, expect, test } from "vite-plus/test"
import { createLiveMachineStore, createLiveRuleStore } from "../../src/browser.js"
import { createVersionStore } from "../../src/runtime/rule-store.js"

test.each([createLiveMachineStore, createLiveRuleStore])(
  "a successful rollback supersedes older requests only, including queued invalid candidates",
  async (create) => {
    const source = "machine M { initial A final A }"
    const store = create()
    const pending = store.apply(source)
    expect(store.rollback()).toBeNull()
    const one = await pending
    assert(one.ok)
    const two = await store.apply(source)
    assert(two.ok)
    const stale = [store.apply(source), store.apply("machine Broken {")]
    expect(store.rollback()).toBe(one.bundle)
    const fresh = store.apply(source)
    for (const previous of stale) {
      expect(await previous).toMatchObject({ ok: false, errors: [{ code: "apply-superseded" }] })
    }
    expect(await fresh).toMatchObject({ ok: true, bundle: { version: 3 } })
    expect(store.snapshot()).toMatchObject({ version: 3, historyDepth: 1, lastDiagnostics: [] })
    expect(store.rollback()).toBe(one.bundle)
    expect(store.rollback()).toBeNull()
    expect(store.getCurrent()).toBe(one.bundle)
  },
)

function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}

test.each(["resolve", "reject"])(
  "rollback during compilation suppresses stale %s and its diagnostics",
  async (completion) => {
    const start = signal()
    const finish = signal()
    const store = createVersionStore(async (name, version) => {
      if (name === "slow") {
        start.resolve()
        await finish.promise
        if (completion === "reject") throw new Error("late error")
      }
      if (name === "throw") throw new Error("broken loader")
      return { ok: true as const, bundle: { name, version }, diagnostics: [] }
    })
    await store.apply("a")
    await store.apply("b")
    const stale = store.apply("slow")
    await start.promise
    expect(store.rollback()).toMatchObject({ name: "a" })
    const before = store.snapshot()
    finish.resolve()
    expect(await stale).toMatchObject({ ok: false, errors: [{ code: "apply-superseded" }] })
    expect(store.snapshot()).toEqual(before)
    await expect(store.apply("throw")).rejects.toThrow("broken loader")
    expect(await store.apply("final")).toMatchObject({ ok: true, bundle: { version: 3 } })
  },
)
