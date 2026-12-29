machine Fulfillment {
  events { PACK LABEL PAUSE RESUME(approved: boolean) ARCHIVE }
  guards { canPause isLocked }
  actions { notify }
  ruleset canResume(event: RESUME) -> boolean {
    | event.type == "RESUME" and event.approved => true
    | _ => false
  }

  initial Active
  state Active {
    initial Work
    history deep last -> Work
    on PAUSE [guard canPause and !guard isLocked] -> Paused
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
  state Paused { on RESUME [ruleset canResume(event)] -> Active.last }
  final Complete
}
