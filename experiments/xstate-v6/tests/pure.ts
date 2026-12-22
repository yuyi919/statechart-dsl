import { createActor, type InputFrom, type OutputFrom } from "xstate"
import {
  implementCheckout,
  implementPaymentFlow,
  type PaymentInput,
  type PaymentResult,
} from "@spike/checkout"
import { canPay } from "@spike/checkout/rules"

const input = { orderId: "example", amount: 5 }
const actors = {
  chargeCard: async (value: PaymentInput, _signal: AbortSignal) => ({ id: value.orderId }),
}
const paymentAudit = { logAudit: (value: PaymentInput) => console.log(value.amount) }
const paymentFlow = implementPaymentFlow({ actions: paymentAudit, actors })
const children = { paymentFlow }
const actions = { logAudit: (allowed: boolean) => console.log(allowed) }
const checkout = implementCheckout({ actions, children, rules: { canPay } })
const actor = createActor(checkout, { input })
actor.send({ type: "PAY" })

type Equal<T, U> = 0 extends 1 & T ? false : [T, U] extends [U, T] ? true : false
type Check<T extends true> = T
export type Proof = [
  Check<Equal<InputFrom<typeof paymentFlow>, PaymentInput>>,
  Check<Equal<InputFrom<typeof checkout>, PaymentInput>>,
  Check<Equal<OutputFrom<typeof paymentFlow>, PaymentResult>>,
  Check<Equal<OutputFrom<typeof checkout>, PaymentResult>>,
]

// @ts-expect-error missing child action
implementPaymentFlow({ actors })
// @ts-expect-error missing actor
implementPaymentFlow({ actions: paymentAudit })
implementPaymentFlow({
  actions: paymentAudit,
  // @ts-expect-error wrong operation input
  actors: { chargeCard: async (id: string) => ({ id }) },
})
// @ts-expect-error wrong receipt
implementPaymentFlow({ actions: paymentAudit, actors: { chargeCard: async () => ({ id: 1 }) } })
// @ts-expect-error missing parent action
implementCheckout({ children })
// @ts-expect-error same name, different local params
implementCheckout({ actions: paymentAudit, children })
// @ts-expect-error missing child
implementCheckout({ actions })
// @ts-expect-error child must be bound by invocation alias
implementCheckout({ actions, children: { PaymentFlow: paymentFlow } })
// @ts-expect-error child input required
createActor(paymentFlow)
// @ts-expect-error invalid parent input
createActor(checkout, { input: { orderId: "missing amount" } })
// @ts-expect-error invalid event
actor.send({ type: "OTHER" })
// @ts-expect-error a receipt is not a machine result
export const invalid: OutputFrom<typeof checkout> = { id: "1" }
