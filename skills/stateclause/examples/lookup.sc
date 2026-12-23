error Timeout
error Denied(reason: string)
type Problem = Denied | Timeout
type Reply = Result<Option<number>, Problem>

machine Lookup {
  input { key: string }
  context {
    key: string = input.key
    reply: Reply = Result.Ok(Option.None)
  }
  output: Reply
  events { CANCEL }
  actors { query(key: string): Promise<Reply> fails unknown }
  actions { explain(reason: string) }
  delays { deadline }

  ruleset classify -> Option<number> fails Problem {
    | _ => ctx.reply
  }

  initial Request
  state Request {
    invoke query(ctx.key) {
      onDone -> RouteReply assign { reply = event.output }
      onError -> Unavailable
    }
    timeout deadline -> Expired
    on CANCEL -> Cancelled
  }
  choice RouteReply {
    match classify {
      | Result.Ok(Option.Some(value)) => Found
      | Result.Ok(Option.None) => Missing
      | Result.Err(Denied(reason)) => Refused(reason)
      | Result.Err(Timeout()) => Expired
    }
  }
  state Refused(reason: string) {
    entry explain(input.reason)
    after 1s -> Rejected
  }
  final Found output ctx.reply
  final Missing output ctx.reply
  final Rejected output ctx.reply
  final Expired output Result.Err(Timeout())
  final Cancelled output Result.Err(Denied("cancelled"))
  final Unavailable output Result.Err(Denied("unavailable"))
}
