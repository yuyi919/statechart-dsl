import { Context, Effect } from "effect"
import { createEffectActor, type RequirementsFrom } from "@xstate/effect"
import type { InputFrom, OutputFrom } from "xstate"
import { PaymentGateway } from "@spike/services"
import {
  implementCheckoutEffect,
  implementPaymentFlowEffect,
  type PaymentInput,
  type PaymentResult,
} from "@spike/checkout/effect"
import { implementCheckout, implementPaymentFlow } from "@spike/checkout"

const input = { orderId: "example", amount: 5 }
const actors = {
  chargeCard: (value: PaymentInput) => PaymentGateway.use((gateway) => gateway.charge(value)),
}
const paymentAudit = { logAudit: (value: PaymentInput) => Effect.log(value.amount) }
const paymentFlow = implementPaymentFlowEffect({ actions: paymentAudit, actors })
const children = { paymentFlow }
const actions = { logAudit: (allowed: boolean) => Effect.log(allowed) }
const checkout = implementCheckoutEffect({ actions, children })
const program = Effect.scoped(createEffectActor(checkout, { input }))
void Effect.runPromise(
  Effect.provideService(program, PaymentGateway, {
    charge: (value) => Effect.succeed({ id: value.orderId }),
  }),
)

class Audit extends Context.Service<Audit, { write: () => Effect.Effect<void> }>()("test/Audit") {}
const audited = implementPaymentFlowEffect({
  actions: { logAudit: () => Audit.use((audit) => audit.write()) },
  actors,
})
const auditedCheckout = implementCheckoutEffect({ actions, children: { paymentFlow: audited } })
const parentAudit = implementCheckoutEffect({
  actions: { logAudit: () => Audit.use((audit) => audit.write()) },
  children,
})
type Equal<T, U> = 0 extends 1 & T ? false : [T, U] extends [U, T] ? true : false
type Check<T extends true> = T
export type Proof = [
  Check<Equal<InputFrom<typeof paymentFlow>, PaymentInput>>,
  Check<Equal<InputFrom<typeof checkout>, PaymentInput>>,
  Check<Equal<OutputFrom<typeof paymentFlow>, PaymentResult>>,
  Check<Equal<OutputFrom<typeof checkout>, PaymentResult>>,
  Check<Equal<RequirementsFrom<typeof paymentFlow>, PaymentGateway>>,
  Check<Equal<RequirementsFrom<typeof checkout>, PaymentGateway>>,
  Check<Equal<RequirementsFrom<typeof parentAudit>, PaymentGateway | Audit>>,
  Check<Equal<RequirementsFrom<typeof auditedCheckout>, PaymentGateway | Audit>>,
]

// @ts-expect-error missing gateway after actor scope supplied
void Effect.runPromise(program)
// @ts-expect-error missing child action
implementPaymentFlowEffect({ actors })
// @ts-expect-error missing actor
implementPaymentFlowEffect({ actions: paymentAudit })
implementPaymentFlowEffect({
  actions: paymentAudit,
  // @ts-expect-error wrong receipt
  actors: { chargeCard: () => Effect.succeed({ id: 1 }) },
})
implementPaymentFlowEffect({
  actions: paymentAudit,
  // @ts-expect-error invalid failure
  actors: { chargeCard: () => Effect.fail("no") },
})
implementPaymentFlowEffect({
  actions: paymentAudit,
  // @ts-expect-error wrong operation input
  actors: { chargeCard: (id: string) => Effect.succeed({ id }) },
})
// @ts-expect-error missing action
implementCheckoutEffect({ children })
// @ts-expect-error missing child
implementCheckoutEffect({ actions })
// @ts-expect-error a background action must not fail
implementCheckoutEffect({ actions: { logAudit: () => Effect.fail("no") }, children })
// @ts-expect-error incorrect input
createEffectActor(checkout, { input: { amount: "0" } })

const pureActions = { logAudit: () => {} }
const pure = implementPaymentFlow({
  actions: pureActions,
  actors: { chargeCard: async () => ({ id: "1" }) },
})
// @ts-expect-error pure child in effect parent
implementCheckoutEffect({ actions, children: { paymentFlow: pure } })
// @ts-expect-error effect child in pure parent
implementCheckout({ actions: pureActions, children })
// @ts-expect-error never discard an Effect in a pure action
implementCheckout({ actions, children: { paymentFlow: pure } })
