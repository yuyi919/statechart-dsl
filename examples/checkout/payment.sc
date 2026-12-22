machine PaymentFlow {
  input { orderId: string }
  context {
    orderId: string = input.orderId
    receipt: string = ""
  }
  output: string
  actors { charge(orderId: string): Promise<string> }

  initial Charging
  state Charging {
    invoke charge(ctx.orderId) {
      onDone -> Paid assign { receipt = event.output }
    }
  }
  final Paid output ctx.receipt
}
