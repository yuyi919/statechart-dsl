machine PaymentRouting {
  input { amount: number ticket: string }
  context {
    amount: number = input.amount
    ticket: string = input.ticket
    receipt: string | null = null
  }
  events { APPROVE DECLINE CHARGED ARCHIVED }
  actions { notify }
  ruleset needsReview -> boolean {
    | ctx.amount > 100 => true
    | _ => false
  }

  initial Check
  state Check {
    initial Route
    choice Route {
      match needsReview {
        | true => Review(ctx.amount)
        | false => Accepted
      }
    }
    state Review(amount: number) {
      on APPROVE -> Accepted
      on DECLINE -> Rejected
    }
    final Accepted
    onDone -> Price
  }
  choice Price {
    match ctx.amount {
      | 0 => Complete assign { receipt = ctx.ticket }
      | _ => Processing
    }
  }
  parallel Processing {
    region billing {
      initial Charging
      state Charging { on CHARGED -> Paid }
      final Paid
    }
    region records {
      initial Archiving
      state Archiving { on ARCHIVED -> Filed }
      final Filed
    }
    onDone -> Complete assign { receipt = ctx.ticket } / notify
  }
  final Complete
  final Rejected
}
