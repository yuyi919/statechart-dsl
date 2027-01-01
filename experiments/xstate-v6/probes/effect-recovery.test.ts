import assert from "node:assert/strict"
import test from "node:test"
import {
  createEffectActor,
  createEffectLogic,
  EffectFailure,
  sendAndAwait,
  setupEffect,
  waitFor as waitForEffect,
} from "@xstate/effect"
import { Effect } from "effect"
import { createMachine, types } from "xstate"

const fault = new RangeError("failed")

await test("a background action defect reaches the state active when it fails", async () => {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const trace: unknown[] = []
  // Mirror the self and captured value that the Effect emitter supplies to a
  // named action. Use a gate so it fails only after another event commits.
  const machine = setupEffect({
    schemas: { actions: { audit: { params: types<{ value: number }>() } } },
    actions: {
      audit: ({ value }) =>
        Effect.gen(function* () {
          trace.push(["start", value])
          started.resolve()
          yield* Effect.promise(() => release.promise)
          return yield* Effect.die(fault)
        }),
    },
  }).createMachine({
    initial: "working",
    context: { n: 0 },
    states: {
      working: {
        on: {
          GO: ({ actions, context, self }, enq) => {
            enq(actions.audit, { self, value: context.n })
            return { target: "after", context: { n: 1 } }
          },
        },
      },
      after: { on: { NEXT: { target: "later" } }, onError: { target: "early" } },
      later: {
        onError: ({ event, context }) => {
          trace.push([event.type, context.n])
          if (EffectFailure.is(event.error)) {
            for (const reason of event.error.cause.reasons)
              if (reason._tag === "Die") trace.push(reason.defect)
          }
          return { target: "late" }
        },
      },
      early: {},
      late: {},
    },
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fx = yield* createEffectActor(machine)
        const receipt = yield* sendAndAwait(fx, { type: "GO" }).pipe(Effect.timeout("2 seconds"))
        assert.equal(receipt.value, "after")
        yield* Effect.promise(() => started.promise).pipe(Effect.timeout("2 seconds"))
        const next = yield* sendAndAwait(fx, { type: "NEXT" })
        assert.equal(next.value, "later")
        assert.deepEqual(trace, [["start", 0]])
        release.resolve()
        yield* waitForEffect(fx, (s) => s.matches("late"), { timeout: "2 seconds" })
        assert.deepEqual(trace, [["start", 0], ["xstate.error.execution", 1], fault])
      }),
    ),
  )
})

for (const outcome of ["cancel", "crash", "Fail", "Die", "Interrupt", "onDone"] as const) {
  await test(`Effect child cleanup and invocation failure: ${outcome}`, async () => {
    const started = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    const trace: string[] = []
    const failures: unknown[] = []
    const job = createEffectLogic(
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            trace.push("release")
            released.resolve()
          }),
        )
        trace.push("start")
        started.resolve()
        if (outcome === "Fail") return yield* Effect.fail(fault)
        if (outcome === "Die") return yield* Effect.die(fault)
        if (outcome === "Interrupt") return yield* Effect.interrupt
        if (outcome === "onDone") return 7
        return yield* Effect.never
      }),
    )
    const machine = createMachine({
      initial: "working",
      states: {
        working: {
          invoke: {
            id: "job",
            src: job,
            onError: ({ event }) => {
              failures.push(event.error)
              return { target: "rejected" }
            },
            onDone: ({ event }) => {
              trace.push(`done:${event.output}`)
              throw fault
            },
          },
          on: {
            CANCEL: { target: "cancelled" },
            CRASH: () => {
              throw fault
            },
          },
          onError: { target: "caught" },
          exit: (_, enq) => enq(() => trace.push("exit")),
        },
        caught: {},
        rejected: {},
        cancelled: {},
      },
    })
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fx = yield* createEffectActor(machine)
          yield* Effect.promise(() => started.promise).pipe(Effect.timeout("2 seconds"))
          if (outcome === "cancel" || outcome === "crash") {
            yield* sendAndAwait(fx, { type: outcome === "cancel" ? "CANCEL" : "CRASH" })
          }
          yield* waitForEffect(fx, (s) => !s.matches("working") || s.status === "error", {
            timeout: "2 seconds",
          }).pipe(Effect.catchTag("ActorStoppedError", () => Effect.void))
          // Observe release before this test closes the outer scope.
          yield* Effect.promise(() => released.promise).pipe(Effect.timeout("2 seconds"))
          const snapshot = fx.getSnapshot()
          if (outcome === "crash" || outcome === "onDone") {
            assert.equal(snapshot.status, "error")
            assert.equal(snapshot.error, fault)
            assert.equal(snapshot.value, "working")
            assert.deepEqual(failures, [])
          } else {
            assert.equal(snapshot.status, "active")
            assert.deepEqual(Object.keys(snapshot.children), [])
            if (outcome === "cancel") {
              assert.equal(snapshot.value, "cancelled")
              assert.deepEqual(failures, [])
            } else {
              assert.equal(snapshot.value, "rejected")
              assert.equal(failures.length, 1)
              assert.ok(EffectFailure.is(failures[0]))
              assert.deepEqual(
                failures[0].cause.reasons.map((reason) => reason._tag),
                [outcome],
              )
            }
          }
        }),
      ),
    )
    if (outcome === "cancel") assert.deepEqual(trace, ["start", "exit", "release"])
    else if (outcome === "crash") assert.deepEqual(trace, ["start", "release"])
    else if (outcome === "onDone") assert.deepEqual(trace, ["start", "release", "done:7"])
    else assert.deepEqual(trace, ["start", "release", "exit"])
  })
}
