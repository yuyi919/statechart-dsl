// Complex example: nominal newtype + nominal ADT + mixed structural union + pattern-matching ruleset + exhaustive match
newtype OrderId = string

data RiskLevel {
  Low
  Medium(reason: string)
  High(score: number)
}

data Decision {
  Approve
  Review(reason: string)
  Reject(reason: string)
}

type Currency = "CNY" | "USD" | "JPY"
type Money = { amount: number, currency: Currency }
type RiskInput = RiskLevel | OrderId | { manualFlag: boolean } | "bypass" | null

machine RiskOrderFlow {
  context {
    orderId: OrderId = OrderId("ord_1001")
    blacklisted: boolean = false
    isVip: boolean = false
    risk: RiskInput = RiskLevel.Low
  }

  events {
    SUBMIT(money: Money)
    APPROVE
    CANCEL
  }

  actions {
    notifyReviewer(reason: string)
    recordReject(reason: string)
  }

  ruleset evaluateOrder -> Decision {
    | ctx.blacklisted == true                            => Decision.Reject("blacklisted")
    | ctx.risk is "bypass"                               => Decision.Approve
    | ctx.risk is { manualFlag: true }                   => Decision.Review("manual_flag")
    | ctx.risk is RiskLevel.High(score) where score > 80 => Decision.Reject("high_risk")
    | ctx.risk is RiskLevel.Medium(reason)               => Decision.Review(reason)
    | event.money.amount >= 10000 and !ctx.isVip         => Decision.Review("high_amount")
    _ => Decision.Approve
  }

  initial idle

  state idle {
    on SUBMIT -> match evaluateOrder {
      | Decision.Approve        => charging
      | Decision.Review(reason) => awaitingApproval / notifyReviewer(reason)
      | Decision.Reject(reason) => rejected / recordReject(reason)
    }
  }

  state awaitingApproval {
    on APPROVE -> charging
    on CANCEL -> rejected
  }

  state charging {
    on CANCEL -> rejected
  }

  final rejected
}
