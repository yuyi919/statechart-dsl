import assert from "node:assert/strict"
import { createActor, initialTransition, toPromise } from "xstate"
import { restoreActor } from "xstate/persist"
import { Effect } from "effect"
import { createEffectActor, join, send } from "@xstate/effect"
import { Audit, Gateway, Standby } from "@stateclause/effect-services"
import { Option, Result, implementLookup } from "@stateclause/effect-example"
import { implementLookupEffect } from "@stateclause/effect-example/effect"
import { bindCheckout } from "../dist/bindings.mjs"

const ok = Result.Ok(Option.Some("online"))
const pure = implementLookup({ actors: { query: async () => ok } })
assert.equal(await toPromise(createActor(pure).start()), ok)

let calls = 0
const lookup = implementLookupEffect({
  actors: {
    query() {
      calls++
      return Effect.succeed(ok)
    },
  },
})

// Subscribe before start so the error is observed even for immediate invocation.
for (const logic of [lookup, lookup.provide({})]) {
  const actor = createActor(logic, { id: "root/with/slashes" })
  const result = toPromise(actor)
  actor.start()
  await assert.rejects(result, { name: "TypeError", message: /Lookup.*createEffectActor/ })
  assert.equal(actor.getSnapshot().status, "error")
  assert.equal(actor.getSnapshot().output, undefined)
}
assert.equal(calls, 0)
const success = await Effect.runPromise(
  Effect.scoped(
    Effect.gen(function* () {
      const actor = yield* createEffectActor(lookup)
      return yield* join(actor)
    }),
  ),
)
assert.equal(success, ok)
assert.equal(calls, 1)

const errors: unknown[] = []
const { checkout } = bindCheckout((error) => errors.push(error), false)
const [initial] = initialTransition(checkout)
assert.equal(initial.status, "active")
const snapshot = checkout.getPersistedSnapshot(initial)
for (const actor of [createActor(checkout), restoreActor(checkout, snapshot)]) {
  const result = toPromise(actor)
  actor.start()
  if (actor.getSnapshot().status === "active") actor.send({ type: "PAY" })
  await assert.rejects(result, { name: "TypeError", message: /Checkout.*createEffectActor/ })
  assert.equal(actor.getSnapshot().status, "error")
  assert.equal(actor.getSnapshot().output, undefined)
}

const resumed = Effect.gen(function* () {
  const actor = yield* createEffectActor(checkout, { snapshot })
  yield* send(actor, { type: "PAY" })
  return yield* join(actor)
})
assert.equal(
  await Effect.runPromise(
    resumed.pipe(
      Effect.scoped,
      Effect.provideService(Audit, () => Effect.void),
      Effect.provideService(Gateway, (id) => Effect.succeed("receipt-" + id)),
      Effect.provideService(Standby, () => Effect.succeed("backup")),
    ),
  ),
  "receipt-one",
)
assert.deepEqual(errors, [])
