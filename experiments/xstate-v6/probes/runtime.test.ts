import assert from "node:assert/strict"
import test from "node:test"
import { createEffectActor, sendAndAwait, waitFor } from "@xstate/effect"
import { Cause, Effect } from "effect"
import { createMachine } from "xstate"

for (const timer of ["after", "Effect.timeout"]) {
  await test(`#5890 ${timer} fires during a bounded stream of self-sends`, async (t) => {
    const traffic = createMachine({
      context: { count: 0 },
      initial: "running",
      states: {
        running: {
          after: timer === "after" ? { 5: { target: "expired" } } : undefined,
          on: {
            TICK: ({ context, self }, enq) => {
              if (context.count < 1500) enq.sendTo(self, { type: "TICK" })
              return { context: { count: context.count + 1 } }
            },
          },
        },
        expired: {},
      },
    })
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const actor = yield* createEffectActor(traffic)
          actor.send({ type: "TICK" })
          if (timer === "after") {
            yield* waitFor(actor, (s) => s.matches("expired"), { timeout: "2 seconds" })
          } else {
            const error = yield* Effect.flip(Effect.never.pipe(Effect.timeout("5 millis")))
            assert.ok(Cause.isTimeoutError(error))
          }
          const count = actor.getSnapshot().context.count
          t.diagnostic(`${timer}(5 ms) fired at TICK ${count}`)
          assert.ok(count > 0 && count < 1501)
        }),
      ),
    )
  })
}

await test("#5892 pending child completion is lost on immediate JSON restore", async () => {
  const child = createMachine({
    initial: "working",
    states: {
      working: { on: { WORK: { target: "done" } } },
      done: { type: "final" },
    },
  })
  const parent = createMachine({
    initial: "working",
    states: {
      working: {
        invoke: { id: "child", src: child, onDone: { target: "success" } },
        on: { GO: (_, enq) => enq.sendTo("child", { type: "WORK" }) },
      },
      success: {},
    },
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const actor = yield* createEffectActor(parent)
        const capture = (): ReturnType<typeof actor.getPersistedSnapshot> =>
          JSON.parse(JSON.stringify(actor.getPersistedSnapshot()))
        yield* sendAndAwait(actor, { type: "GO" })
        const pending = capture()
        assert.partialDeepStrictEqual(pending, {
          value: "working",
          children: { child: { snapshot: { status: "done" } } },
        })
        yield* waitFor(actor, (s) => s.matches("success"), { timeout: "1 second" })
        const settled = yield* createEffectActor(parent, { snapshot: capture() })
        assert.ok(settled.getSnapshot().matches("success"))

        const restored = yield* createEffectActor(parent, { snapshot: pending })
        const failure = yield* Effect.flip(
          waitFor(restored, (s) => s.matches("success"), {
            timeout: "1 second",
          }),
        )
        assert.ok(Cause.isTimeoutError(failure))
        assert.equal(restored.getSnapshot().status, "active")
        assert.ok(restored.getSnapshot().matches("working"))
      }),
    ),
  )
})
