// A fresh bid or a correction is authoritative. At expiry use the standing bid.
machine BidWindow {
  events { BID(amount: number) REVISE(amount: number) }
  context { standing: number = 80 }
  output: number

  facts(event: Option<BID | REVISE>) {
    valid = event is Option.Some({ amount }) if amount >= 0
  }
  ruleset settle(event: Option<BID | REVISE>, reserve: number) {
    Some(event) if facts.valid and event.amount >= reserve => event.amount
    | Some(_) => 0
    | None => ctx.standing
  }

  initial Waiting
  state Waiting {
    on BID | REVISE -> match settle(Option.Some(event), 50) {
      0 => Declined
      | _ => Sold assign { standing = event.amount }
    }
    after 100ms -> Expiry
  }
  choice Expiry {
    match settle(Option.None, 50) {
      0 => Declined
      | _ => Sold
    }
  }
  final Declined output 0
  final Sold output ctx.standing
}
