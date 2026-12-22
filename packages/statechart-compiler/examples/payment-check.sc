services { Billing Audit }
error LookupError
error Declined(reason: string)
type Reply = Result<Option<string>, Declined>

machine PaymentCheck {
  context {
    orderId: string = ""
    result: Reply | null = null
    receipt: string = ""
    reason: string = ""
    retries: number = 0
    waitMs: number = 1500
  }
  events { LOOKUP(orderId: string) CANCEL }
  internalEvents { RESOLVED(reply: Reply) }
  actors { lookup(orderId: string): Promise<Reply> failure LookupError requires Billing, Audit }
  actions { record(receipt: string) requires Audit }
  delays { retry deadline }

  ruleset response -> Option<string> failure Declined {
    | _ => event.reply
  }

  initial Idle
  state Idle {
    on LOOKUP -> Checking assign { orderId = event.orderId }
  }
  state Checking {
    invoke lookup(ctx.orderId) {
      onDone -> Routing assign { result = event.output } / raise RESOLVED(event.output)
      onError -> Retry
    }
    timeout deadline -> TimedOut
    on CANCEL -> Cancelled
  }
  state Routing {
    on RESOLVED -> match response {
      | Result.Ok(Option.Some(id)) => Found assign { receipt = id } / record(id)
      | Result.Ok(Option.None) => Missing
      | Result.Err(Declined(why)) => DeclinedPayment assign { reason = why }
    }
  }
  choice Retry {
    match ctx.retries {
      | 0 => Waiting
      | _ => Failed
    }
  }
  state Waiting {
    after retry -> Checking assign { retries = 1 }
    on CANCEL -> Cancelled
  }
  final Found
  final Missing
  final DeclinedPayment
  final Failed
  final TimedOut
  final Cancelled
}
