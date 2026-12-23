services { Shipping }
error Offline

machine Courier {
  input { id: string }
  context {
    id: string = input.id
    receipt: string | null = null
  }
  output: string | null
  actors { ship(id: string): Promise<string> fails Offline requires Shipping }

  initial Booking
  state Booking {
    invoke ship(ctx.id) {
      onDone -> Booked assign { receipt = event.output }
      onError -> Refused
    }
  }
  final Booked output ctx.receipt
  final Refused output null
}
