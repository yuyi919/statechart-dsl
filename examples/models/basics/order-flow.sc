// The mock only rejects before sending a charge. A declined card is not a retryable fault.
machine OrderFlow {
  context {
    orderId: string = "ord_001"
    retryCount: number = 0
  }

  events {
    SUBMIT(amount: number)
    APPROVE
    CANCEL
  }

  actions {
    logStart
    recordError(reason: unknown)
    notifyUser(msg: string)
  }

  guards {
    isHighValue(amount: number)
  }

  actors {
    chargeCard(orderId: string, retryCount: number): Promise<string>
  }

  ruleset mayRetry -> boolean {
    ctx.retryCount < 2 => true
    _ => false
  }

  initial idle

  state idle {
    on SUBMIT [guard isHighValue(event.amount)] -> awaitingApproval
    on SUBMIT -> charging
  }

  state awaitingApproval {
    on APPROVE -> charging
    on CANCEL -> cancelled
    after 15s -> cancelled / notifyUser("审批超时 (15s)")
  }

  state charging {
    entry logStart
    invoke chargeCard(ctx.orderId, ctx.retryCount) {
      onDone -> paid
      onError [ruleset mayRetry] -> charging reenter
        assign { retryCount = ctx.retryCount + 1 } / recordError(event.error)
      onError -> failed / recordError(event.error)
    }
    on CANCEL -> cancelled
  }

  final paid
  final failed
  final cancelled
}
