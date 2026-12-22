import { Context, type Effect } from "effect"

export class PaymentGateway extends Context.Service<
  PaymentGateway,
  {
    charge: (input: {
      orderId: string
      amount: number
    }) => Effect.Effect<{ id: string }, { _tag: "Declined"; reason: string }>
  }
>()("@spike/services/PaymentGateway") {}
