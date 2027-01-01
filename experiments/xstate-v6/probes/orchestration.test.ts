import assert from "node:assert/strict"
import test from "node:test"
import { createEffectActor, sendAndAwait, waitFor as waitForEffect } from "@xstate/effect"
import { Effect } from "effect"
import {
  createActor,
  createAsyncLogic,
  createCallbackLogic,
  createMachine,
  initialTransition,
  SimulatedClock,
  transition,
  waitFor,
} from "xstate"

// Pin the upstream behavior, including differences between execution loops.
// Keep this independent of StateClause's parser, generated code and host policies.
const fault = new RangeError("division by zero")
function fail(): never {
  throw fault
}

for (const local of [true, false]) {
  const boundary = local ? "state" : "root"
  await test(`synchronous transition failure with a ${boundary} error boundary`, async (t) => {
    const machine = createMachine({
      id: "calc",
      initial: "working",
      onError: { target: "#calc.rootRecovery" },
      states: {
        working: {
          on: { DIVIDE: fail },
          onError: local ? { target: "localRecovery" } : undefined,
        },
        localRecovery: {},
        rootRecovery: {},
      },
    })
    const event = { type: "DIVIDE" } as const
    const [before] = initialTransition(machine)
    assert.throws(
      () => transition(machine, before, event),
      (error) => error === fault,
    )

    const actor = createActor(machine)
    t.after(() => actor.stop())
    const errors: unknown[] = []
    actor.subscribe({ error: (error) => errors.push(error) })
    actor.start()
    actor.send(event)
    assert.deepEqual(errors, [])
    assert.equal(actor.getSnapshot().status, "active")
    assert.equal(actor.getSnapshot().value, local ? "localRecovery" : "rootRecovery")

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fx = yield* createEffectActor(machine)
          // An acknowledged send can still leave the actor in a terminal error.
          yield* sendAndAwait(fx, event)
          const snapshot = fx.getSnapshot()
          assert.equal(snapshot.status, "error")
          assert.equal(snapshot.error, fault)
          assert.equal(snapshot.value, "working")
        }),
      ),
    )
  })
}

await test("a queued action fails after commit and the destination handles it", async (t) => {
  const machine = createMachine({
    initial: "before",
    states: {
      before: {
        on: {
          GO: (_, enq) => {
            enq(fail)
            return { target: "after" }
          },
        },
        onError: { target: "sourceRecovery" },
      },
      after: { onError: { target: "destinationRecovery" } },
      sourceRecovery: {},
      destinationRecovery: {},
    },
  })
  const event = { type: "GO" } as const
  const actor = createActor(machine).start()
  t.after(() => actor.stop())
  actor.send(event)
  assert.equal(actor.getSnapshot().value, "destinationRecovery")
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fx = yield* createEffectActor(machine)
        yield* sendAndAwait(fx, event)
        yield* waitForEffect(fx, (s) => s.matches("destinationRecovery"), { timeout: "2 seconds" })
        assert.equal(fx.getSnapshot().status, "active")
      }),
    ),
  )
})

await test("a left region execution error can also reach a sibling handler", (t) => {
  for (const handlers of ["left", "right", "both"]) {
    const machine = createMachine({
      type: "parallel",
      states: {
        left: {
          initial: "ready",
          states: {
            ready: {
              on: { GO: fail },
              onError: handlers !== "right" ? { target: "caught" } : undefined,
            },
            caught: {},
          },
        },
        right: {
          initial: "ready",
          states: {
            ready: { onError: handlers !== "left" ? { target: "caught" } : undefined },
            caught: {},
          },
        },
      },
    })
    const actor = createActor(machine).start()
    t.after(() => actor.stop())
    actor.send({ type: "GO" })
    assert.equal(actor.getSnapshot().status, "active")
    assert.deepEqual(actor.getSnapshot().value, {
      left: handlers === "right" ? "ready" : "caught",
      right: handlers === "left" ? "ready" : "caught",
    })
  }
})

await test("invoke.onError handles rejection but not an exception inside onDone", async (t) => {
  for (const reject of [true, false]) {
    const machine = createMachine({
      initial: "working",
      states: {
        working: {
          invoke: {
            id: "job",
            src: createAsyncLogic({ run: async () => (reject ? fail() : 0) }),
            onDone: fail,
            onError: { target: "rejected" },
          },
          onError: { target: "caught" },
        },
        rejected: {},
        caught: {},
      },
    })
    const actor = createActor(machine).start()
    t.after(() => actor.stop())
    const settled = await waitFor(actor, (s) => !s.matches("working"), { timeout: 2000 })
    assert.equal(settled.status, "active")
    assert.equal(settled.value, reject ? "rejected" : "caught")

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fx = yield* createEffectActor(machine)
          // waitFor may observe a stopped actor. Check the actual cause on the snapshot.
          yield* Effect.exit(
            waitForEffect(fx, (s) => !s.matches("working"), { timeout: "2 seconds" }),
          )
          const snapshot = fx.getSnapshot()
          assert.equal(snapshot.status, reject ? "active" : "error")
          assert.equal(snapshot.value, reject ? "rejected" : "working")
          if (!reject) assert.equal(snapshot.error, fault)
        }),
      ),
    )
  }
})

await test("unhandled failure aborts a pending invocation without running exit or CANCEL", (t) => {
  for (const crash of [true, false]) {
    const trace: string[] = []
    const machine = createMachine({
      initial: "working",
      states: {
        working: {
          invoke: {
            src: createAsyncLogic({
              run: async ({ signal }) => {
                signal.addEventListener("abort", () => trace.push("abort"))
                return new Promise<never>(() => {})
              },
            }),
          },
          on: { CRASH: fail, CANCEL: { target: "cancelled" } },
          exit: (_, enq) => enq(() => trace.push("exit")),
        },
        cancelled: {},
      },
    })
    const actor = createActor(machine)
    t.after(() => actor.stop())
    const errors: unknown[] = []
    actor.subscribe({ error: (error) => errors.push(error) })
    actor.start()
    if (crash) actor.send({ type: "CRASH" })
    actor.send({ type: "CANCEL" })
    assert.equal(actor.getSnapshot().status, crash ? "error" : "active")
    assert.equal(actor.getSnapshot().value, crash ? "working" : "cancelled")
    assert.deepEqual(errors, crash ? [fault] : [])
    assert.deepEqual(trace, crash ? ["abort"] : ["exit", "abort"])
  }
})

await test("childDone selects the current invocation even when given a previous job's ID", (t) => {
  const signals: AbortSignal[] = []
  const machine = createMachine({
    context: { received: 0 },
    initial: "idle",
    states: {
      idle: { on: { GO: { target: "working" } } },
      working: {
        on: { CANCEL: { target: "idle" } },
        invoke: {
          id: "job",
          src: createAsyncLogic({
            run: ({ signal }) => {
              signals.push(signal)
              return new Promise<number>(() => {})
            },
          }),
          onDone: ({ event }) => ({ target: "done", context: { received: event.output } }),
        },
      },
      done: {},
    },
  })
  const actor = createActor(machine, { simulate: true }).start()
  t.after(() => actor.stop())
  actor.send({ type: "GO" })
  const first = actor.getSnapshot().children.job
  assert.ok(first)
  const stale = { id: "job", output: 37 } as const
  actor.send({ type: "CANCEL" })
  assert.equal(signals[0].aborted, true)
  actor.send({ type: "GO" })
  const second = actor.getSnapshot().children.job
  assert.ok(second)
  assert.equal(first.id, second.id)
  assert.notEqual(first.sessionId, second.sessionId)
  assert.equal(signals[1].aborted, false)

  // The replay host must check the invocation generation before calling childDone.
  actor.simulate.childDone(stale)
  assert.equal(actor.getSnapshot().value, "done")
  assert.equal(actor.getSnapshot().context.received, 37)
  assert.equal(signals[1].aborted, true)
  assert.throws(() => actor.simulate.childDone(stale))
})

await test("a targetless invocation timeout keeps the child until the state deadline", (t) => {
  for (const leave of [true, false]) {
    const clock = new SimulatedClock()
    const trace: string[] = []
    const machine = createMachine({
      initial: "busy",
      states: {
        busy: {
          timeout: 20,
          onTimeout: ({ event }, enq) => {
            enq(() => trace.push(event.type))
            return { target: "stateExpired" }
          },
          invoke: {
            id: "job",
            src: createCallbackLogic(() => {
              trace.push("started")
              return () => trace.push("stopped")
            }),
            timeout: 10,
            onTimeout: ({ event }, enq) => {
              enq(() => trace.push(event.type + "/" + event.actorId))
              return leave ? { target: "jobExpired" } : {}
            },
          },
        },
        jobExpired: {},
        stateExpired: {},
      },
    })
    const actor = createActor(machine, { clock }).start()
    t.after(() => actor.stop())
    clock.set(9)
    assert.deepEqual(trace, ["started"])
    clock.set(10)
    // Exit cleanup runs before the queued action of the transition that leaves.
    const atDeadline = leave
      ? ["started", "stopped", "xstate.timeout.actor/job"]
      : ["started", "xstate.timeout.actor/job"]
    assert.equal(actor.getSnapshot().value, leave ? "jobExpired" : "busy")
    assert.deepEqual(Object.keys(actor.getSnapshot().children), leave ? [] : ["job"])
    assert.deepEqual(trace, atDeadline)
    clock.set(20)
    assert.equal(actor.getSnapshot().value, leave ? "jobExpired" : "stateExpired")
    assert.deepEqual(trace, leave ? atDeadline : [...atDeadline, "stopped", "xstate.timeout.state"])
  }
})
