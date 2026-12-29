machine StockReservation {
  context { requested: number = 3 available: number = 0 }
  events { ACCEPT(units: number) CANCEL }
  actors { stock: Promise<Result<number, string>> fails unknown }
  actions { reserve(units: number) reject(reason: string) }

  facts(event: ACCEPT) { positive = event.units > 0 }
  ruleset offer(event: ACCEPT) -> Option<number> {
    | event.type == "ACCEPT" => Option.Some(event.units)
    | _ => Option.None
  }

  initial Checking
  state Checking {
    invoke stock {
      onDone -> match event.output {
        | Result.Ok(n) where n >= ctx.requested => Reserved / reserve(ctx.requested)
        | Result.Ok(n) => Availability assign { available = n }
        | Result.Err(reason) => Refused / reject(reason)
      }
      onError -> Offline
    }
    on CANCEL -> Cancelled
  }
  choice Availability {
    match ctx.available {
      | _ where ctx.available > 0 => Partial
      | _ => SoldOut
    }
  }
  state Partial {
    on ACCEPT -> match offer(event) {
      | Option.Some(n) where facts.positive and n <= ctx.available => Reserved / reserve(n)
      | _ => Partial
    }
    on CANCEL -> Cancelled
  }
  final Reserved
  final SoldOut
  final Refused
  final Offline
  final Cancelled
}
