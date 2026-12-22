import assert from "node:assert/strict"
import test from "node:test"
import { Effect } from "effect"
import { createCallbackLogic, createMachine } from "xstate"
import { createDurable } from "xstate/durable"

await test("#5867 external stop reaches the grandchild before a pending start resolves", async (t) => {
  const reached = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const trace: string[] = []
  // As in upstream stop.test.ts, delay just one adapter operation. A Promise
  // returned from an ordinary action would not hold the durable queue.
  const gated: typeof createDurable = (logic, adapter, options) =>
    createDurable(
      logic,
      {
        ...adapter,
        async startActor(child) {
          if (child.id === "slow") {
            reached.resolve()
            await release.promise
            trace.push("released")
          }
          await adapter.startActor?.(child)
        },
      },
      options,
    )
  t.mock.module("xstate/durable", { exports: { createDurable: gated } })
  const { createEffectActor } = await import("@xstate/effect")
  const leaf = createCallbackLogic(() => {
    trace.push("started")
    return () => {
      trace.push("cleaned")
    }
  })
  const middle = createMachine({ invoke: { id: "leaf", src: leaf } })
  const root = createMachine({
    invoke: { id: "middle", src: middle },
    initial: "idle",
    states: {
      idle: { on: { GO: { target: "working" } } },
      working: { invoke: { id: "slow", src: createCallbackLogic(() => {}) } },
    },
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const actor = yield* createEffectActor(root)
        const child = actor.getSnapshot().children.middle
        assert.ok(child)
        actor.send({ type: "GO" })
        try {
          yield* Effect.promise(() => reached.promise).pipe(Effect.timeout("2 seconds"))
          assert.deepEqual(trace, ["started"])
          actor.stop()
          assert.equal(actor.getSnapshot().status, "stopped")
          assert.equal(child.getSnapshot().status, "stopped")
          assert.deepEqual(trace, ["started", "cleaned"])
        } finally {
          release.resolve()
        }
      }),
    ),
  )
  assert.deepEqual(trace, ["started", "cleaned", "released"])
})
