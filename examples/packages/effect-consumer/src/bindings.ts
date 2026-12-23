import { Effect } from "effect"
import { PaymentDeclined } from "@stateclause/effect-example"
import {
  Audit,
  PaymentGateway,
  Standby,
  implementCheckoutEffect,
  implementPaymentFlowEffect,
} from "@stateclause/effect-example/effect"

// Keep the host independent of the generated nominal error type.
const decline = Effect.mapError((error: { reason: string }) => PaymentDeclined(error.reason))

// Name the generated factory types so the declaration emitter preserves private brands.
type Bound = {
  primary: ReturnType<typeof implementPaymentFlowEffect<never, PaymentGateway>>
  backup: ReturnType<typeof implementPaymentFlowEffect<never, Standby>>
  checkout: ReturnType<typeof implementCheckoutEffect<never, PaymentGateway, never, Standby, Audit>>
}

export function bindCheckout(record: (error: unknown) => void, recover: boolean): Bound {
  const actions = { record }
  const primary = implementPaymentFlowEffect({
    actions,
    actors: {
      charge(id) {
        const payment = PaymentGateway.use((charge) => charge(id)).pipe(decline)
        if (!recover) return payment
        return payment.pipe(
          Effect.catchTag("PaymentDeclined", (error) =>
            Effect.succeed("recovered-" + error.reason),
          ),
        )
      },
    },
  })
  const backup = implementPaymentFlowEffect({
    actions,
    actors: { charge: (id) => Standby.use((charge) => charge(id)).pipe(decline) },
  })
  const checkout = implementCheckoutEffect({
    actions: { log: () => Audit.use((write) => write()) },
    children: { primary, backup },
  })
  return { checkout, primary, backup }
}
