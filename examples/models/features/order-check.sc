error PaymentDeclined(reason: string)
error Timeout
type PaymentError = PaymentDeclined | Timeout

machine OrderCheck {
  input { member: boolean amount: number expired: boolean }
  context {
    member: boolean = input.member
    amount: number = input.amount
    expired: boolean = input.expired
    percent: number = 0
    reason: string = ""
  }
  output: Result<number, PaymentError>

  ruleset discount -> Option<number> {
    | ctx.member => Option.Some(10)
    | _ => Option.None
  }
  ruleset check -> number failure PaymentError {
    | ctx.expired => Result.Err(Timeout())
    | ctx.amount > 500 => Result.Err(PaymentDeclined("limit"))
    | _ => Result.Ok(ctx.percent)
  }

  initial Lookup
  choice Lookup {
    match discount {
      | Option.Some(rate) => Review assign { percent = rate }
      | Option.None => Review
    }
  }
  choice Review {
    match check {
      | Result.Ok(rate) => Accepted assign { percent = rate }
      | Result.Err(PaymentDeclined(why)) => Declined assign { reason = why }
      | Result.Err(Timeout()) => Expired
    }
  }
  final Accepted output Result.Ok(ctx.percent)
  final Declined output Result.Err(PaymentDeclined(ctx.reason))
  final Expired output Result.Err(Timeout())
}
