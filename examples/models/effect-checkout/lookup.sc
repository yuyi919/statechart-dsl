error Timeout

machine Lookup {
  actors { query: Promise<Result<Option<string>, Timeout>> }
  output: Result<Option<string>, Timeout>
  context { result: Result<Option<string>, Timeout> = Result.Ok(Option.None) }
  ruleset lookup -> Option<string> fails Timeout { | _ => ctx.result }
  initial waiting
  state waiting {
    invoke query {
      onDone -> done assign { result = event.output }
      onError -> failed
    }
  }
  final done output ctx.result
  final failed output Result.Err(Timeout())
}
