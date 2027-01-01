import assert from "node:assert/strict"
import { once } from "node:events"
import test from "node:test"
import { Schema } from "effect"
import {
  createActor,
  createAsyncLogic,
  createMachine,
  InvalidSnapshotError,
  machineVersions,
} from "xstate"
import { createDurable, type DurableCheckpoint } from "xstate/durable"
import { restoreActor, snapshotSchema } from "xstate/persist"

const policy = { id: "policy", initial: "waiting", states: { waiting: {} } } as const
const old = createMachine({
  ...policy,
  version: "1",
  schemas: { context: Schema.toStandardSchemaV1(Schema.Struct({ n: Schema.Number })) },
  context: { n: 7 },
})
const updated = {
  ...policy,
  version: "2",
  schemas: { context: Schema.toStandardSchemaV1(Schema.Struct({ n: Schema.NonEmptyString })) },
  context: { n: "text" },
} as const

function savePolicy() {
  const actor = createActor(old).start()
  const saved = JSON.stringify(actor.getPersistedSnapshot())
  actor.stop()
  return saved
}

await test("only a versioned snapshot carries the machine identity across JSON", (t) => {
  const unversioned = createActor(createMachine({ ...policy, context: { n: 7 } })).start()
  t.after(() => unversioned.stop())
  const raw = JSON.stringify(unversioned.getPersistedSnapshot())
  assert.equal(JSON.parse(raw).machine, undefined)
  const other = createMachine({ ...policy, id: "other", context: updated.context })
  const accepted = restoreActor(other, JSON.parse(raw)).start()
  t.after(() => accepted.stop())
  assert.equal(accepted.getSnapshot().status, "active")
  assert.deepEqual(accepted.getSnapshot().context, { n: 7 })

  const unstamped = restoreActor(old, JSON.parse(raw))
  const wrongId = restoreActor(
    createMachine({ ...updated, id: "other", version: "1" }),
    JSON.parse(savePolicy()),
  )
  for (const actor of [unstamped, wrongId]) {
    t.after(() => actor.stop())
    assert.equal(actor.getSnapshot().status, "error")
  }
  assert.match(String(unstamped.getSnapshot().error), /E36|does not match machine version/)
  assert.match(String(wrongId.getSnapshot().error), /E35|Machine ID mismatch/)
})

await test("a matching version and a no-op migration can both hide a context mismatch", async (t) => {
  const raw = savePolicy()
  const same = createMachine({ ...updated, version: "1" })
  const skipped = createMachine({ ...updated, migrate: (snapshot) => snapshot })
  for (const machine of [same, skipped]) {
    const actor = restoreActor(machine, JSON.parse(raw)).start()
    t.after(() => actor.stop())
    assert.equal(actor.getSnapshot().status, "active")
    const saved = JSON.parse(JSON.stringify(actor.getPersistedSnapshot()))
    assert.deepEqual(saved.machine, { id: "policy", version: machine.version })
    assert.deepEqual(saved.context, { n: 7 })
    const result = await snapshotSchema(machine)["~standard"].validate(saved)
    assert.match(result.issues?.[0]?.message ?? "", /Invalid context/)
  }

  const moved = createMachine({
    ...updated,
    migrate: (snapshot) => ({ ...snapshot, value: "retired", context: { n: "7" } }),
  })
  const rejected = restoreActor(moved, JSON.parse(raw))
  t.after(() => rejected.stop())
  assert.equal(rejected.getSnapshot().status, "error")
  assert.ok(rejected.getSnapshot().error instanceof InvalidSnapshotError)
})

await test("a registered migration checks both sides before an actor starts", async (t) => {
  const next = createMachine(updated)
  const versions = machineVersions([old, next])
  const raw = savePolicy()
  let conversions = 0
  const migrate = (source: unknown, empty = false) =>
    versions.migrateSnapshot(source, {
      to: "2",
      migrations: {
        "1": (snapshot) => {
          conversions++
          return { ...snapshot, context: { n: empty ? "" : String(snapshot.context.n) } }
        },
      },
    })
  await assert.rejects(migrate({ ...JSON.parse(raw), context: { n: "7" } }), /Invalid context.*'1'/)
  assert.equal(conversions, 0)
  await assert.rejects(migrate(JSON.parse(raw), true), /Invalid context.*'2'/)
  assert.equal(conversions, 1)
  const checked = await migrate(JSON.parse(raw))
  assert.equal(conversions, 2)
  assert.deepEqual(checked.machine, { id: "policy", version: "2" })
  const resumed = restoreActor(next, checked).start()
  t.after(() => resumed.stop())
  assert.equal(resumed.getSnapshot().status, "active")
  assert.equal(resumed.getSnapshot().value, "waiting")
  assert.deepEqual(resumed.getSnapshot().context, { n: "7" })
})

await test("a full inbox follows the restored child even under a different execution ID", async () => {
  const job = createMachine({ initial: "done", states: { done: { type: "final" } } })
  const order = createMachine({
    id: "order",
    version: "1",
    initial: "working",
    states: {
      working: { invoke: { id: "job", src: job, onDone: { target: "done" } } },
      done: {},
    },
  })
  const start = (executionId: string, transitionIndex?: number) =>
    createDurable(order, {
      executionId,
      transitionIndex,
      executeAction: () => assert.fail("unexpected action"),
      enqueueRootEvent: () => assert.fail("unexpected delivery outside the batch"),
      waitForEvent: () => ({ type: "EMPTY" }),
    })
  const run = start("order-A")
  const [working, entry] = run.initialTransition()
  await run.executeEffects(entry)
  const raw = JSON.stringify(run.checkpoint(working))
  const saved: DurableCheckpoint = JSON.parse(raw)
  assert.equal(Object.hasOwn(saved, "executionId"), false)
  assert.equal(saved.nextTransitionIndex, 1)
  assert.partialDeepStrictEqual(saved.snapshot, {
    machine: { id: "order", version: "1" },
    value: "working",
    children: { job: { snapshot: { status: "done" } } },
  })
  assert.equal(saved.inbox.length, 1)
  assert.partialDeepStrictEqual(saved.inbox[0], {
    source: { "@actor": "order/job" },
    event: { type: "xstate.done.actor", actorId: "job", sessionId: "order-A:1" },
  })
  assert.throws(() => start("order-A", 0).restore(saved), RangeError)

  async function assertMissingCompletion(data: DurableCheckpoint | DurableCheckpoint["snapshot"]) {
    const lost = start("order-A", 1)
    const [stuck, restart] = lost.restore(data)
    await lost.executeEffects(restart)
    assert.equal(stuck.value, "working")
    assert.equal((await lost.waitForEvent()).type, "EMPTY")
  }
  // Even giving the bare snapshot the correct index cannot recover its inbox.
  await assertMissingCompletion(saved.snapshot)

  for (const id of ["order-A", "order-B"]) {
    const resumed = start(id)
    const [pending, effects] = resumed.restore(JSON.parse(raw))
    assert.equal(effects.length, 0)
    await resumed.executeEffects(effects)
    const event = await resumed.waitForEvent()
    assert.partialDeepStrictEqual(event, { type: "xstate.done.actor", sessionId: id + ":1" })
    // Saving here would lose this event unless the host also journaled it.
    if (id === "order-A") {
      const taken = resumed.checkpoint(pending)
      assert.deepEqual(taken.inbox, [])
      await assertMissingCompletion(JSON.parse(JSON.stringify(taken)))
    }
    const [done, exit] = resumed.transition(pending, event)
    await resumed.executeEffects(exit)
    assert.equal(done.value, "done")
    assert.equal(resumed.nextTransitionIndex, 2)
    assert.equal((await resumed.waitForEvent()).type, "EMPTY")
  }
})

for (const { window, deduplicate, expected } of [
  { window: "before write", deduplicate: true, expected: 1 },
  { window: "after write", deduplicate: true, expected: 1 },
  { window: "after write", deduplicate: false, expected: 2 },
]) {
  await test(`Durable retries ${window} with deduplication=${deduplicate}`, async () => {
    const requests: string[] = []
    const deliveries: string[] = []
    let writes = 0
    const receipts = new Map<string, string>()
    const started = Promise.withResolvers<void>()
    const reply = Promise.withResolvers<void>()
    let interrupted = 0
    const charge = createAsyncLogic<string, { key: string }>({
      async run({ input, signal }) {
        const key = input.key
        requests.push(key)
        const first = requests.length === 1
        const shouldWrite = !first || window === "after write"
        if (shouldWrite && (!deduplicate || !receipts.has(key))) {
          writes++
          receipts.set(key, "receipt-" + writes)
        }
        if (first) {
          started.resolve()
          await once(signal, "abort")
          interrupted++
          throw signal.reason
        }
        await reply.promise
        const receipt = receipts.get(key)
        assert.ok(receipt)
        return receipt
      },
    })
    const payment = createMachine({
      id: "payment",
      version: "1",
      initial: "working",
      states: {
        working: {
          invoke: {
            id: "charge",
            src: charge,
            input: { key: "order-7/charge/1" },
            onDone: { target: "paid" },
          },
          on: { STOP: { target: "stopped" } },
        },
        paid: {},
        stopped: {},
      },
    })
    const start = () => {
      const incoming = Promise.withResolvers<{ type: string }>()
      return createDurable(payment, {
        executionId: "payment-7",
        executeAction: () => assert.fail("unexpected action"),
        enqueueRootEvent: (_, event) => {
          deliveries.push(event.type)
          incoming.resolve(event)
        },
        waitForEvent: () => incoming.promise,
      })
    }

    const run = start()
    const [working, entry] = run.initialTransition()
    await run.executeEffects(entry)
    await started.promise
    const saved: DurableCheckpoint = JSON.parse(JSON.stringify(run.checkpoint(working)))
    assert.partialDeepStrictEqual(saved.snapshot, {
      children: { charge: { snapshot: { status: "active", input: { key: "order-7/charge/1" } } } },
    })
    assert.deepEqual(saved.inbox, [])
    assert.equal(writes, window === "before write" ? 0 : 1)
    // Discard this later transition. Its only purpose is to stop the original worker.
    const [stopped, stop] = run.transition(working, { type: "STOP" })
    await run.executeEffects(stop)
    assert.equal(stopped.value, "stopped")
    assert.equal(interrupted, 1)

    const resumed = start()
    const [pending, restart] = resumed.restore(saved)
    assert.deepEqual(requests, ["order-7/charge/1"])
    assert.deepEqual(
      restart.map((effect) => effect.id),
      ["restore:1:0"],
    )
    assert.equal(restart[0].descriptor.type, "@xstate.start")
    await resumed.executeEffects(restart)
    assert.deepEqual(requests, ["order-7/charge/1", "order-7/charge/1"])
    assert.equal(resumed.nextTransitionIndex, 1)
    // Reply outside executeEffects. The host's own mailbox must deliver this one.
    reply.resolve()
    const event = await resumed.waitForEvent()
    assert.deepEqual(deliveries, ["xstate.done.actor"])
    assert.equal(writes, expected)
    assert.partialDeepStrictEqual(event, {
      type: "xstate.done.actor",
      output: "receipt-" + expected,
    })
    const [paid, exit] = resumed.transition(pending, event)
    await resumed.executeEffects(exit)
    assert.equal(paid.value, "paid")
    const settled: DurableCheckpoint = JSON.parse(JSON.stringify(resumed.checkpoint(paid)))
    const last = start()
    const [final, remaining] = last.restore(settled)
    await last.executeEffects(remaining)
    assert.equal(final.value, "paid")
    assert.equal(remaining.length, 0)
    assert.equal(requests.length, 2)
  })
}
