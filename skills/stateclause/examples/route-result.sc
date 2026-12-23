// Route a transient result without copying the whole reply into context.
machine RouteResult {
  context { minimum: number = 10 }
  actors { query: Promise<Result<number, string>> fails unknown }
  actions { report(value: number) log(reason: string) }
  events { CANCEL }

  initial Querying
  state Querying {
    invoke query {
      onDone -> match event.output {
        | Result.Ok(n) where n >= ctx.minimum => Accepted / report(n)
        | Result.Ok(_) => BelowMinimum
        | Result.Err(reason) => Declined / log(reason)
      }
      onError -> Unavailable
    }
    on CANCEL -> Cancelled
  }
  final Accepted
  final BelowMinimum
  final Declined
  final Unavailable
  final Cancelled
}
