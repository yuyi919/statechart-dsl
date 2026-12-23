machine PaymentStatus {
  context { receipt: string | null = null }
  events {
    FAIL(reason: string)
    RETRY(currency: string)
    SETTLE(receipt: string)
    CLOSE
  }
  actions {
    requestPayment(currency: string)
    showFailure(failure: string)
    showReceipt(receipt: string)
  }

  initial Pending("USD")
  state Pending(currency: string) {
    entry requestPayment(input.currency)
    on FAIL -> Failed(event.reason)
    on SETTLE -> Settled assign { receipt = event.receipt }
  }
  state Failed(reason: string) {
    entry showFailure(input.reason)
    on RETRY -> Pending(event.currency)
  }
  state Settled where { receipt: string } {
    entry showReceipt(ctx.receipt)
    on CLOSE -> Closed
  }
  final Closed
}
