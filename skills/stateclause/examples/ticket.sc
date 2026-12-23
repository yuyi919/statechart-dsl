machine Ticket {
  context { owner: string | null = null }
  events { CLAIM(name: string) UPDATE(name: string) CLOSE }
  internalEvents { CONFIRM(name: string) }
  emitted { Claimed(name: string) }
  actions { display(name: string) }

  initial Open
  state Open {
    on CLAIM -> Checking(event.name)
  }
  state Checking(name: string) {
    entry raise CONFIRM(input.name)
    on CONFIRM -> Assigned assign { owner = event.name } / emit Claimed(event.name)
  }
  state Assigned where { owner: string } {
    entry display(ctx.owner)
    on UPDATE -> Assigned reenter assign { owner = event.name }
    on CLOSE -> Closed
  }
  final Closed
}
