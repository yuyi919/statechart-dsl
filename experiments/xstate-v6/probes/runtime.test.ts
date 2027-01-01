import assert from "node:assert/strict"
import test from "node:test"
import { createEffectActor, sendAndAwait, waitFor } from "@xstate/effect"
import { Cause, Effect } from "effect"
import { createMachine } from "xstate"
import { createDurable, type DurableCheckpoint } from "xstate/durable"

for (const timer of ["after", "Effect.timeout"]) {
  await test(`#5890 ${timer} fires during a bounded stream of self-sends`, async (t) => {
    const traffic = createMachine({
      context: { count: 0 },
      initial: "ready",
      states: {
        // Arm the state deadline on the first tick, not during actor startup.
        ready: {
          on: {
            TICK: ({ self }, enq) => {
              enq.sendTo(self, { type: "TICK" })
              return { target: "running", context: { count: 1 } }
            },
          },
        },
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
          // The external Effect timer must also start after traffic has begun.
          yield* sendAndAwait(actor, { type: "TICK" })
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

await test("#5892 pending child completion is lost on immediate JSON restore", async () => {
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

await test("#5892 only a full Durable checkpoint keeps the queued completion", async () => {
  const start = () =>
    createDurable(parent, {
      executionId: "order",
      executeAction: () => assert.fail("unexpected action"),
      enqueueRootEvent: () => assert.fail("unexpected event outside the batch"),
      waitForEvent: () => ({ type: "EMPTY" }),
    })
  const run = start()
  const [initial, entry] = run.initialTransition()
  await run.executeEffects(entry)
  const [working, send] = run.transition(initial, { type: "GO" })
  await run.executeEffects(send)
  const checkpoint: DurableCheckpoint = JSON.parse(JSON.stringify(run.checkpoint(working)))
  assert.partialDeepStrictEqual(checkpoint.snapshot, {
    value: "working",
    children: { child: { snapshot: { status: "done" } } },
  })
  assert.equal(checkpoint.inbox.length, 1)
  assert.partialDeepStrictEqual(checkpoint.inbox[0].event, {
    type: "xstate.done.actor",
    actorId: "child",
  })

  // EMPTY is returned only when the execution has to ask the host for input.
  const bare = start()
  const [pending, restart] = bare.restore(checkpoint.snapshot)
  await bare.executeEffects(restart)
  assert.equal((await bare.waitForEvent()).type, "EMPTY")
  assert.equal(pending.value, "working")

  const resumed = start()
  const [restored, effects] = resumed.restore(checkpoint)
  await resumed.executeEffects(effects)
  assert.equal(resumed.nextTransitionIndex, 2)
  const [result, exit] = resumed.transition(restored, await resumed.waitForEvent())
  await resumed.executeEffects(exit)
  assert.equal(result.value, "success")
  assert.equal((await resumed.waitForEvent()).type, "EMPTY")
})
