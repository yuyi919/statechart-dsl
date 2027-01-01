import assert from "node:assert/strict"
import test from "node:test"
import { createEffectActor, sendAndAwait, waitFor as waitForEffect } from "@xstate/effect"
import { Effect } from "effect"
import {
  createActor,
  createAsyncLogic,
  createMachine,
  InfiniteTransitionError,
  initialTransition,
  transition,
  waitFor,
} from "xstate"

// Native XState configurations only. Keep errors identical across phases so a
// handler cannot tell where the error came from by looking at its message.
const fault = new RangeError("failed")
const secondary = new Error("recovery failed")
const go = { type: "GO" } as const

for (const phase of ["success", "evaluation", "action", "recovery"] as const) {
  await test(`commit, visible effects and terminal cause: ${phase}`, async (t) => {
    const trace: string[] = []
    const causes: unknown[] = []
    const machine = createMachine({
      id: "work",
      context: { n: 0 },
      initial: "before",
      onError: { target: "#work.fallback" },
      states: {
        before: {
          on: {
            GO: (_, enq) => {
              enq(() => trace.push("write"))
              if (phase === "evaluation") throw fault
              enq(() => {
                trace.push("action")
                if (phase !== "success") throw fault
              })
              enq(() => trace.push("tail"))
              return { target: "after", context: { n: 1 } }
            },
          },
          onError: ({ context, event }) => {
            trace.push(`source:${context.n}`)
            causes.push(event.error)
            return { target: "recovered" }
          },
        },
        after: {
          onError: ({ context, event }) => {
            trace.push(`destination:${context.n}`)
            causes.push(event.error)
            if (phase === "recovery") throw secondary
            return { target: "recovered" }
          },
        },
        recovered: {},
        fallback: {},
      },
    })
    const [before] = initialTransition(machine)
    if (phase === "evaluation") {
      assert.throws(
        () => transition(machine, before, go),
        (error) => error === fault,
      )
    } else {
      const [next, effects] = transition(machine, before, go)
      assert.equal(next.value, "after")
      assert.equal(next.context.n, 1)
      assert.equal(effects.length, 3)
    }
    assert.equal(before.value, "before")
    assert.equal(before.context.n, 0)
    assert.deepEqual(trace, [])
    assert.deepEqual(causes, [])

    const actor = createActor(machine)
    t.after(() => actor.stop())
    const errors: unknown[] = []
    actor.subscribe({ error: (error) => errors.push(error) })
    actor.start()
    actor.send(go)
    const result = actor.getSnapshot()
    assert.equal(result.context.n, phase === "evaluation" ? 0 : 1)
    assert.equal(result.status, phase === "recovery" ? "error" : "active")
    assert.equal(result.value, phase === "success" || phase === "recovery" ? "after" : "recovered")
    assert.deepEqual(errors, phase === "recovery" ? [fault] : [])
    if (phase === "recovery") assert.equal(result.error, fault)
    assert.deepEqual(causes, phase === "success" ? [] : [fault])
    const success = ["write", "action", "tail"]
    assert.deepEqual(
      trace,
      phase === "success"
        ? success
        : phase === "evaluation"
          ? ["source:0"]
          : ["write", "action", "destination:1"],
    )

    trace.length = 0
    causes.length = 0
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fx = yield* createEffectActor(machine)
          // The receipt describes this send. An action failure is processed later.
          const receipt = yield* sendAndAwait(fx, go)
          if (phase === "evaluation") {
            assert.equal(receipt.status, "error")
            assert.equal(receipt.error, fault)
            assert.equal(receipt.value, "before")
            assert.equal(receipt.context.n, 0)
            assert.deepEqual(trace, [])
            assert.deepEqual(causes, [])
            return
          }
          assert.equal(receipt.status, "active")
          assert.equal(receipt.value, "after")
          assert.equal(receipt.context.n, 1)
          if (phase === "success") {
            assert.deepEqual(trace, success)
            assert.deepEqual(causes, [])
            return
          }
          yield* waitForEffect(fx, (s) => s.matches("recovered") || s.status === "error", {
            timeout: "2 seconds",
          }).pipe(Effect.catchTag("ActorStoppedError", () => Effect.void))
          const settled = fx.getSnapshot()
          assert.equal(settled.status, phase === "recovery" ? "error" : "active")
          assert.equal(settled.value, phase === "recovery" ? "after" : "recovered")
          assert.equal(settled.context.n, 1)
          if (phase === "recovery") assert.equal(settled.error, secondary)
          assert.deepEqual(causes, [fault])
          assert.deepEqual(trace, [...success, "destination:1"])
        }),
      ),
    )
  })
}

for (const phase of ["success", "rejection", "onDone", "action"] as const) {
  await test(`parallel handlers and failure provenance: ${phase}`, async (t) => {
    const seen: unknown[] = []
    let runs = 0
    function observe(site: string, event: { type: string; error: unknown }) {
      const origin = "actorId" in event ? event.actorId : Object.keys(event).sort()
      seen.push([site, event.type, origin, event.error])
      return { target: "caught" } as const
    }
    const machine = createMachine({
      type: "parallel",
      states: {
        left: {
          initial: "ready",
          states: {
            ready: {
              invoke: {
                id: "job",
                src: createAsyncLogic({
                  run: async () => {
                    runs++
                    if (phase === "rejection") throw fault
                    return 7
                  },
                }),
                onError: ({ event }) => observe("invoke", event),
                onDone: ({ event }, enq) => {
                  seen.push(["done", event.output])
                  if (phase === "onDone") throw fault
                  if (phase === "action")
                    enq(() => {
                      throw fault
                    })
                  return { target: "completed" }
                },
              },
              onError: ({ event }) => observe("source", event),
            },
            completed: { onError: ({ event }) => observe("destination", event) },
            caught: {},
          },
        },
        right: {
          initial: "ready",
          states: {
            ready: { onError: ({ event }) => observe("sibling", event) },
            caught: {},
          },
        },
      },
    })
    const done = ["done", 7]
    const execution = ["xstate.error.execution", ["error", "type"], fault]
    const rejection = ["xstate.error.actor", "job", fault]
    const expected = {
      success: [done],
      rejection: [
        ["invoke", ...rejection],
        ["sibling", ...rejection],
      ],
      onDone: [done, ["source", ...execution], ["sibling", ...execution]],
      action: [done, ["destination", ...execution], ["sibling", ...execution]],
    }
    const value =
      phase === "success"
        ? { left: "completed", right: "ready" }
        : { left: "caught", right: "caught" }
    const [initial, effects] = initialTransition(machine)
    assert.deepEqual(initial.value, { left: "ready", right: "ready" })
    assert.deepEqual(
      effects.map((effect) => effect.type),
      ["@xstate.spawn", "@xstate.start"],
    )
    assert.equal(runs, 0)
    const actor = createActor(machine).start()
    t.after(() => actor.stop())
    const result = await waitFor(actor, (s) => s.matches(value), { timeout: 2000 })
    assert.equal(result.status, "active")
    assert.deepEqual(result.value, value)
    assert.deepEqual(seen, expected[phase])
    assert.equal(runs, 1)
    seen.length = 0
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fx = yield* createEffectActor(machine)
          yield* waitForEffect(fx, (s) => s.matches(value) || s.status === "error", {
            timeout: "2 seconds",
          }).pipe(Effect.catchTag("ActorStoppedError", () => Effect.void))
          const settled = fx.getSnapshot()
          assert.equal(runs, 2)
          if (phase === "onDone") {
            assert.equal(settled.status, "error")
            assert.equal(settled.error, fault)
            assert.deepEqual(settled.value, { left: "ready", right: "ready" })
            assert.deepEqual(seen, [done])
          } else {
            assert.equal(settled.status, "active")
            assert.deepEqual(settled.value, value)
            assert.deepEqual(seen, expected[phase])
          }
        }),
      ),
    )
  })
}

await test("a failing recovery action can schedule another recovery", async (t) => {
  const seen: unknown[] = []
  const machine = createMachine({
    initial: "working",
    states: {
      working: {
        on: {
          GO: (_, enq) => {
            enq(() => {
              throw fault
            })
            return {}
          },
        },
        onError: ({ event }, enq) => {
          seen.push(event.error)
          // This bound belongs to the probe. Do not rely on a macrostep limit
          // to stop a sequence of failures delivered as separate events.
          if (seen.length >= 3) return { target: "cutoff" }
          enq(() => {
            throw secondary
          })
          return {}
        },
      },
      cutoff: {},
    },
  })
  const actor = createActor(machine)
  t.after(() => actor.stop())
  const errors: unknown[] = []
  actor.subscribe({ error: (error) => errors.push(error) })
  actor.start()
  actor.send(go)
  assert.equal(actor.getSnapshot().status, "error")
  assert.equal(actor.getSnapshot().error, fault)
  assert.deepEqual(seen, [fault])
  assert.deepEqual(errors, [fault])
  seen.length = 0
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fx = yield* createEffectActor(machine)
        yield* sendAndAwait(fx, go)
        yield* waitForEffect(fx, (s) => s.matches("cutoff"), { timeout: "2 seconds" })
        assert.deepEqual(seen, [fault, secondary, secondary])
      }),
    ),
  )
})

await test("a native root handler can consume a protective iteration error", async (t) => {
  const seen: unknown[] = []
  const machine = createMachine({
    id: "bounded",
    options: { maxIterations: 4 },
    context: { turns: 0 },
    initial: "idle",
    states: {
      idle: {
        on: {
          GO: ({ context }, enq) => {
            // Bound the fixture independently even if the upstream guard changes.
            if (context.turns < 8) enq.raise(go)
            return { context: { turns: context.turns + 1 } }
          },
        },
      },
      caught: {},
    },
    onError: ({ event }) => {
      seen.push(event.error)
      return { target: "#bounded.caught" }
    },
  })
  const [before] = initialTransition(machine)
  assert.throws(() => transition(machine, before, go), InfiniteTransitionError)
  assert.equal(seen.length, 0)
  const actor = createActor(machine).start()
  t.after(() => actor.stop())
  actor.send(go)
  assert.equal(actor.getSnapshot().status, "active")
  assert.equal(actor.getSnapshot().value, "caught")
  assert.equal(actor.getSnapshot().context.turns, 0)
  assert.equal(seen.length, 1)
  assert.ok(seen[0] instanceof InfiniteTransitionError)
  assert.equal(seen[0].maxIterations, 4)
  seen.length = 0
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fx = yield* createEffectActor(machine)
        const receipt = yield* sendAndAwait(fx, go)
        assert.equal(receipt.status, "error")
        assert.equal(receipt.value, "idle")
        assert.equal(receipt.context.turns, 0)
        assert.ok(receipt.error instanceof InfiniteTransitionError)
        assert.equal(receipt.error.maxIterations, 4)
        assert.deepEqual(seen, [])
      }),
    ),
  )
})
