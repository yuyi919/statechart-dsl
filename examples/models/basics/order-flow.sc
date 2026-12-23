// Advanced example: async actor invocation, non-reentering error transition, guards, and timeout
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
    incRetry
    recordError(reason: unknown)
    notifyUser(msg: string)
  }

  guards {
    canRetry
    isHighValue(amount: number)
  }

  actors {
    chargeCard(orderId: string): Promise<string>
  }

  initial idle

  state idle {
    on SUBMIT [isHighValue(event.amount)] -> awaitingApproval
    on SUBMIT -> charging
  }

  state awaitingApproval {
    on APPROVE -> charging
    on CANCEL -> cancelled
    after 15s -> cancelled / notifyUser("审批超时 (15s)")
  }

  state charging {
    entry logStart
    invoke chargeCard(ctx.orderId) {
      onDone -> paid
      onError [canRetry] -> charging / incRetry, recordError(event.error)
      onError -> failed / recordError(event.error)
    }
    on CANCEL -> cancelled
  }

  final paid
  final failed
  final cancelled
}
