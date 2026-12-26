machine WrappedQuery {
  actors { load: Readonly<Promise<string>> }
  output: string
  context { text: string = "" }
  initial waiting
  state waiting {
    invoke load {
      onDone -> done assign { text = event.output }
    }
  }
  final done output ctx.text
}
