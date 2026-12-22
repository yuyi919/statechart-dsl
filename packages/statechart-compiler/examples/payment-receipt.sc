machine PaymentReceipt {
  input { orderId: string }
  context {
    id: string = input.orderId
    receipt: string | null = null
  }
  output: string | null

  actions { audit(receipt: string) }
  actors { charge(orderId: string): Promise<string> }

  initial charging
  state charging {
    invoke charge(ctx.id) {
      onDone -> paid assign { receipt = event.output } / audit(event.output)
      onError -> failed assign { receipt = null }
    }
  }
  final paid output ctx.receipt
  final failed output ctx.receipt
}
