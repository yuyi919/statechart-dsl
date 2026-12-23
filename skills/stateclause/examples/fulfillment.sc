machine Fulfillment {
  events { PACK LABEL PAUSE RESUME ARCHIVE }
  guards { canPause }
  actions { notify }

  initial Active
  state Active {
    initial Work
    history deep last -> Work
    on PAUSE [canPause] -> Paused
    parallel Work {
      tags "busy"
      region warehouse {
        initial Packing
        state Packing { on PACK -> Packed }
        final Packed
      }
      region shipping {
        initial Printing
        state Printing { on LABEL -> Printed }
        final Printed
      }
      onDone -> Ready / notify
    }
    state Ready { on ARCHIVE -> Filed }
    final Filed
    onDone -> Complete
  }
  state Paused { on RESUME -> Active.last }
  final Complete
}
