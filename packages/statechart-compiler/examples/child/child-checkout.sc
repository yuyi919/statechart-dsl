// Generate this module with emit-pkg. Bind each alias to its own PaymentFlow logic.
machine Checkout {
  input { orderId: string }
  context {
    id: string = input.orderId
    receipt: string | null = null
  }
  output: string | null
  events { SWITCH }

  initial charging
  state charging {
    invoke primary: PaymentFlow(orderId: ctx.id) {
      onDone -> finished assign { receipt = event.output }
    }
    on SWITCH -> retry
  }
  state retry {
    invoke backup: PaymentFlow(orderId: ctx.id) {
      onDone -> finished assign { receipt = event.output }
    }
  }
  final finished output ctx.receipt
}

machine PaymentFlow {
  input { orderId: string }
  context {
    id: string = input.orderId
    receipt: string | null = null
  }
  output: string | null
  actors { charge(orderId: string): Promise<string> }

  initial charging
  state charging {
    invoke charge(ctx.id) {
      onDone -> paid assign { receipt = event.output }
      onError -> failed
    }
  }
  final paid output ctx.receipt
  // Both final states complete the child and trigger the parent's onDone.
  final failed output null
}
