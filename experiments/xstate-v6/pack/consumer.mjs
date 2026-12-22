import assert from "node:assert/strict"
import * as logic from "@spike/checkout"
import * as rules from "@spike/checkout/rules"
import { createActor, toPromise } from "xstate"

assert.deepEqual(Object.keys(logic), ["implementCheckout", "implementPaymentFlow"])
assert.deepEqual(Object.keys(rules), ["canPay"])
for (const subpath of ["config", "dist/index.mjs"]) {
  assert.throws(() => import.meta.resolve("@spike/checkout/" + subpath), {
    code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
  })
}

const input = { orderId: "smoke", amount: 1 }
const decision = {
  canPay(value) {
    const caller = new Error().stack.split("\n")[2]
    console.log("PAY", caller.split("/dist/").at(-1).replace(")", ""))
    return rules.canPay(value)
  },
}
const expected = { _tag: "Paid", receipt: { id: input.orderId } }
if (process.argv[2] === "effect") {
  const target = await import("@spike/checkout/effect")
  assert.deepEqual(Object.keys(target), [
    "PaymentGateway",
    "implementCheckoutEffect",
    "implementPaymentFlowEffect",
  ])
  const { PaymentGateway } = await import("@spike/services")
  assert.equal(target.PaymentGateway, PaymentGateway)
  const { Effect } = await import("effect")
  const { createEffectActor, join } = await import("@xstate/effect")
  const actions = { logAudit: () => Effect.void }
  const paymentFlow = target.implementPaymentFlowEffect({
    actions,
    actors: { chargeCard: (value) => PaymentGateway.use((gateway) => gateway.charge(value)) },
  })
  const checkout = target.implementCheckoutEffect({
    actions,
    children: { paymentFlow },
    rules: decision,
  })
  const program = Effect.gen(function* () {
    const actor = yield* createEffectActor(checkout, { input })
    actor.send({ type: "PAY" })
    return yield* join(actor)
  })
  const gateway = { charge: ({ orderId }) => Effect.succeed({ id: orderId }) }
  const result = await Effect.runPromise(
    Effect.provideService(Effect.scoped(program), PaymentGateway, gateway),
  )
  assert.deepEqual(result, expected)
} else {
  for (const name of ["effect", "@xstate/effect", "@spike/services"]) {
    assert.throws(() => import.meta.resolve(name), { code: "ERR_MODULE_NOT_FOUND" })
  }
  const audit = []
  const paymentFlow = logic.implementPaymentFlow({
    actions: {
      logAudit: ({ orderId }) => {
        audit.push(orderId)
      },
    },
    actors: { chargeCard: async ({ orderId }) => ({ id: orderId }) },
  })
  const checkout = logic.implementCheckout({
    actions: {
      logAudit: (allowed) => {
        audit.push(allowed)
      },
    },
    children: { paymentFlow },
    rules: decision,
  })
  const actor = createActor(checkout, { input }).start()
  const result = toPromise(actor)
  actor.send({ type: "PAY" })
  assert.deepEqual(await result, expected)
  assert.deepEqual(audit, [true, input.orderId])
}
