machine ReceiptNotice {
  events { PAY(id: string) }
  internalEvents { CONFIRM(id: string) }
  emitted { Paid(id: string) }

  initial Ready
  state Ready {
    on PAY -> Checking / raise CONFIRM(event.id)
  }
  state Checking {
    on CONFIRM -> Done / emit Paid(event.id)
  }
  final Done
}
