import assert from "node:assert/strict"
import { Cause, Effect } from "effect"
import { createEffectActor, EffectFailure, join, send } from "@xstate/effect"
import { Audit, Gateway, Standby } from "@stateclause/effect-services"
import { Option, PaymentDeclined, Result, Timeout } from "@stateclause/effect-example"
import { rulesLookup } from "@stateclause/effect-example/rules"
import {
  Audit as BoundAudit,
  PaymentGateway,
  Standby as BoundStandby,
  implementLookupEffect,
} from "@stateclause/effect-example/effect"
import { bindCheckout } from "../dist/bindings.mjs"

assert.equal(PaymentGateway, Gateway)
assert.equal(BoundStandby, Standby)
assert.equal(BoundAudit, Audit)

const expected = {
  paid: "receipt-one",
  declined: "failed",
  recovered: "recovered-limit",
  switch: "backup-two",
  cancel: "cancelled",
}

for (const scenario of ["paid", "declined", "recovered", "switch", "cancel"] as const) {
  const errors: unknown[] = []
  const { checkout } = bindCheckout((error) => errors.push(error), scenario === "recovered")
  const started = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  let interruptions = 0
  let audits = 0
  const pending = scenario === "switch" || scenario === "cancel"

  const program = Effect.gen(function* () {
    const actor = yield* createEffectActor(checkout)
    yield* send(actor, { type: "PAY" })
    if (pending) {
      yield* Effect.promise(() => started.promise)
      yield* send(actor, { type: scenario === "switch" ? "SWITCH" : "CANCEL" })
      // The transition must release the primary child before the outer scope closes.
      yield* Effect.promise(() => released.promise)
    }
    return yield* join(actor)
  })

  const output = await Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provideService(Audit, () =>
        Effect.sync(() => {
          audits++
        }),
      ),
      Effect.provideService(Standby, (id) => Effect.succeed("backup-" + id)),
      Effect.provideService(Gateway, (id) => {
        if (scenario === "paid") return Effect.succeed("receipt-" + id)
        if (!pending) return Effect.fail({ reason: "limit" })
        return Effect.sync(() => started.resolve()).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              interruptions++
              released.resolve()
            }),
          ),
        )
      }),
      Effect.timeout("5 seconds"),
    ),
  )
  assert.equal(output, expected[scenario])
  assert.equal(audits, 1)
  assert.equal(interruptions, pending ? 1 : 0)
  if (scenario === "declined") {
    assert.equal(errors.length, 1)
    assert.ok(EffectFailure.is(errors[0]))
    const [reason] = errors[0].cause.reasons
    assert.ok(reason && Cause.isFailReason(reason))
    assert.ok(PaymentDeclined.is(reason.error))
    assert.equal(reason.error.reason, "limit")
    console.log("declined → onError", reason.error)
  } else {
    assert.deepEqual(errors, [])
    console.log(scenario, "→", output, pending ? "(primary interrupted)" : "")
  }
}

for (const result of [Result.Ok(Option.None), Result.Err(Timeout())]) {
  const lookup = implementLookupEffect({ actors: { query: () => Effect.succeed(result) } })
  const output = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const actor = yield* createEffectActor(lookup)
        return yield* join(actor)
      }),
    ),
  )
  // onError would construct a different Err. Successful results keep their identity.
  assert.equal(output, result)
  assert.equal(
    rulesLookup.evalRule_lookup({ context: { result }, event: { type: "CHECK" } }),
    result,
  )
  console.log(
    "lookup → onDone",
    result._tag === "Ok" ? "Result.Ok(Option.None)" : "Result.Err(Timeout)",
  )
}
