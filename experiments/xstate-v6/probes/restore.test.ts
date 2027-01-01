import assert from "node:assert/strict"
import test from "node:test"
import { createEffectActor, createEffectLogic, waitFor } from "@xstate/effect"
import { Effect } from "effect"
import { createActor, createMachine, InvalidSnapshotError } from "xstate"
import { createDurable, type DurableCheckpoint } from "xstate/durable"
import { restoreActor } from "xstate/persist"

await test("an unversioned restore accepts old context despite a changed initializer", (t) => {
  const states = { waiting: {} }
  const old = createMachine({ id: "policy", initial: "waiting", states, context: { n: 7 } })
  const next = createMachine({ id: "policy", initial: "waiting", states, context: { n: "text" } })
  const original = createActor(old).start()
  t.after(() => original.stop())
  const saved = JSON.stringify(original.getPersistedSnapshot())
  const fresh = createActor(next).start()
  t.after(() => fresh.stop())
  const restored = restoreActor(next, JSON.parse(saved)).start()
  t.after(() => restored.stop())
  assert.deepEqual(fresh.getSnapshot().context, { n: "text" })
  assert.equal(restored.getSnapshot().status, "active")
  assert.deepEqual(restored.getSnapshot().context, { n: 7 })
})

await test("version mismatch, invalid state and explicit migration have distinct outcomes", (t) => {
  const config = { id: "policy", initial: "waiting", states: { waiting: {} } } as const
  const old = createMachine({ ...config, version: "1", context: { n: 7 } })
  const original = createActor(old).start()
  t.after(() => original.stop())
  const saved = JSON.stringify(original.getPersistedSnapshot())
  assert.deepEqual(JSON.parse(saved).machine, { id: "policy", version: "1" })

  const next = { ...config, version: "2", context: { n: "text" } } as const
  const rejected = restoreActor(createMachine(next), JSON.parse(saved))
  const missing = restoreActor(
    createMachine({ id: "policy", version: "1", initial: "other", states: { other: {} } }),
    JSON.parse(saved),
  )
  const errors: unknown[] = []
  const observer = { error: (error: unknown) => errors.push(error) }
  rejected.subscribe(observer)
  missing.subscribe(observer)
  t.after(() => rejected.stop())
  t.after(() => missing.stop())
  rejected.start()
  missing.start()
  assert.equal(rejected.getSnapshot().status, "error")
  assert.equal(missing.getSnapshot().status, "error")
  const mismatch = rejected.getSnapshot().error
  assert.deepEqual(errors, [mismatch, missing.getSnapshot().error])
  assert.ok(mismatch instanceof Error)
  assert.match(mismatch.message, /E36|does not match machine version/)
  assert.ok(missing.getSnapshot().error instanceof InvalidSnapshotError)

  const migrated = createMachine({
    ...next,
    migrate(snapshot, fromVersion) {
      assert.equal(fromVersion, "1")
      return { ...snapshot, context: { n: String(snapshot.context.n) } }
    },
  })
  const resumed = restoreActor(migrated, JSON.parse(saved)).start()
  t.after(() => resumed.stop())
  assert.equal(resumed.getSnapshot().status, "active")
  assert.deepEqual(resumed.getSnapshot().context, { n: "7" })
  assert.deepEqual(resumed.getPersistedSnapshot().machine, { id: "policy", version: "2" })
})

await test("embedded children restore by registered source or a unique static invoke", (t) => {
  const child = createMachine({
    initial: "idle",
    states: {
      idle: { on: { FINISH: { target: "done" } } },
      done: { type: "final" },
    },
  })
  for (const registered of [false, true]) {
    const parent = createMachine({
      actors: registered ? { worker: child } : {},
      initial: "busy",
      states: {
        busy: {
          invoke: {
            id: "job",
            src: registered ? "worker" : child,
            onDone: { target: "finished" },
          },
        },
        finished: {},
      },
    })
    const original = createActor(parent).start()
    const saved = JSON.stringify(original.getPersistedSnapshot())
    original.stop()
    assert.equal(JSON.parse(saved).children.job.src, registered ? "worker" : undefined)
    const resumed = restoreActor(parent, JSON.parse(saved)).start()
    t.after(() => resumed.stop())
    const job = resumed.getSnapshot().children.job
    assert.ok(job)
    assert.equal(job.getSnapshot().status, "active")
    job.send({ type: "FINISH" })
    assert.equal(resumed.getSnapshot().value, "finished")
  }
})

await test("restoring a pending Effect retries a write made before interruption", async () => {
  const written = Promise.withResolvers<void>()
  const trace: string[] = []
  const charge = createEffectLogic(
    Effect.gen(function* () {
      // Model a service which committed the write but has not replied.
      trace.push("charge")
      if (trace.length === 1) {
        written.resolve()
        yield* Effect.never
      }
    }).pipe(
      Effect.onInterrupt(() =>
        Effect.sync(() => {
          trace.push("interrupted")
        }),
      ),
    ),
  )
  const payment = createMachine({
    initial: "working",
    states: {
      working: { invoke: { id: "charge", src: charge, onDone: { target: "paid" } } },
      paid: {},
    },
  })
  const snapshot = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const actor = yield* createEffectActor(payment)
        yield* Effect.promise(() => written.promise).pipe(Effect.timeout("2 seconds"))
        const pending: ReturnType<typeof actor.getPersistedSnapshot> = JSON.parse(
          JSON.stringify(actor.getPersistedSnapshot()),
        )
        assert.partialDeepStrictEqual(pending, {
          value: "working",
          children: { charge: { snapshot: { status: "active" } } },
        })
        return pending
      }),
    ),
  )
  assert.deepEqual(trace, ["charge", "interrupted"])
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const actor = yield* createEffectActor(payment, { snapshot })
        yield* waitFor(actor, (s) => s.matches("paid"), { timeout: "2 seconds" })
      }),
    ),
  )
  assert.deepEqual(trace, ["charge", "interrupted", "charge"])
})

await test("Durable rejects a mismatched snapshot but raw event replay can reuse an effect ID", async () => {
  const emitted: string[] = []
  const start = (version: "1" | "2") =>
    createDurable(
      createMachine({
        id: "payment",
        version,
        initial: "idle",
        states: {
          idle: {
            on: {
              GO: (_, enq) => {
                const target = version === "1" ? "paid" : "hold"
                enq.emit({ type: target })
                return { target }
              },
            },
          },
          paid: {},
          hold: {},
        },
      }),
      {
        executionId: "payment-1",
        emitEvent(_, event) {
          emitted.push(event.type)
        },
        executeAction: () => assert.fail("unexpected action"),
        waitForEvent: () => assert.fail("unexpected input"),
      },
    )
  const original = start("1")
  const [idle, entry] = original.initialTransition()
  await original.executeEffects(entry)
  const checkpoint: DurableCheckpoint = JSON.parse(JSON.stringify(original.checkpoint(idle)))
  assert.partialDeepStrictEqual(checkpoint.snapshot, { machine: { id: "payment", version: "1" } })
  assert.throws(() => start("2").restore(checkpoint), /E36 \("1", "2"\)/)

  const event = { type: "GO" } as const
  const [first, planned] = original.transition(idle, event)
  await original.executeEffects(planned)
  assert.equal(first.value, "paid")

  const same = start("1")
  const [restored, effects] = same.restore(checkpoint)
  await same.executeEffects(effects)
  const [paid, sent] = same.transition(restored, event)
  await same.executeEffects(sent)
  assert.equal(paid.value, first.value)
  assert.equal(sent[0].id, planned[0].id)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, "1:0")
  assert.equal(sent[0].descriptor.type, "paid")

  // Replay from the beginning bypasses restore's version check.
  const changed = start("2")
  const [initial, init] = changed.initialTransition()
  await changed.executeEffects(init)
  const [hold, replayed] = changed.transition(initial, event)
  await changed.executeEffects(replayed)
  assert.deepEqual(emitted, ["paid", "paid", "hold"])
  assert.equal(hold.value, "hold")
  assert.equal(replayed.length, 1)
  assert.equal(replayed[0].id, sent[0].id)
  assert.equal(replayed[0].descriptor.type, "hold")
})
