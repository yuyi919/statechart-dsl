machine Checkout {
  input { orderId: string amount: number }
  context {
    orderId: string = input.orderId
    amount: number = input.amount
    receipt: string | null = null
    channel: string = ""
  }
  output: string | null
  events { APPROVE DECLINE SWITCH CLOSE }

  ruleset needsReview -> boolean {
    | ctx.amount > 100 => true
    | _ => false
  }

  initial Route
  choice Route {
    match needsReview {
      | true => Review(ctx.amount)
      | false => Primary
    }
  }
  state Review(amount: number) {
    on APPROVE -> Primary
    on DECLINE -> Declined
  }
  state Primary {
    invoke primary: PaymentFlow(orderId: ctx.orderId) {
      onDone -> Settled assign { receipt = event.output, channel = "primary" }
    }
    on SWITCH -> Backup
  }
  state Backup {
    invoke backup: PaymentFlow(orderId: ctx.orderId) {
      onDone -> Settled assign { receipt = event.output, channel = "backup" }
    }
  }
  state Settled where { receipt: string } {
    on CLOSE -> Complete
  }
  final Complete output ctx.receipt
  final Declined output null
}
