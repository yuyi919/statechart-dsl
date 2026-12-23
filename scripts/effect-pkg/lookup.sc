error Timeout

machine Lookup {
  actors { query: Promise<Result<Option<string>, Timeout>> }
  events { CANCEL CHECK }
  actions { record(value: unknown) }
  output: Result<Option<string>, Timeout>
  context { result: Result<Option<string>, Timeout> = Result.Ok(Option.None) }
  ruleset lookup -> Option<string> fails Timeout { | _ => ctx.result }
  initial waiting
  state waiting {
    on CANCEL -> cancelled
    invoke query {
      onDone -> done assign { result = event.output } / record(event.output)
      onError -> failed / record(event.error)
    }
  }
  state cancelled { on CHECK -> done }
  final done output ctx.result
  final failed output Result.Err(Timeout())
}
