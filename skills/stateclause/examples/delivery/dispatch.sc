machine Dispatch {
  input { id: string }
  context {
    id: string = input.id
    receipt: string | null = null
  }
  output: string | null
  events { CANCEL }

  initial Sending
  state Sending {
    invoke primary: Courier(id: ctx.id) {
      onDone -> Finished assign { receipt = event.output }
      onError -> Failed
    }
    on CANCEL -> Cancelled
  }
  final Finished output ctx.receipt
  final Failed output null
  final Cancelled output null
}
