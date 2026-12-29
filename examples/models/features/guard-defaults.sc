// The model rejects invalid amounts even when the host approves every refund.
machine RefundDesk {
  context { limit: number = 50 paused: boolean = false }
  events { SET_LIMIT(amount: number) PAUSE REQUEST(amount: number) }

  predicate valid(amount: number) { amount > 0 and amount <= 1000 }
  guards {
    accepting { not ctx.paused }
    fast(amount: number) { amount <= ctx.limit }
  }

  initial Ready
  state Ready {
    on SET_LIMIT [valid(event.amount)] assign { limit = event.amount }
    on PAUSE assign { paused = true }
    on REQUEST [not valid(event.amount)] -> Invalid
    on REQUEST [guard accepting and guard fast(event.amount)] -> Approved
    on REQUEST -> Review
  }
  final Invalid
  final Approved
  final Review
}
