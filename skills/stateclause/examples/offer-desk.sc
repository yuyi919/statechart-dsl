type Offer = { cents: number, memo?: string }
machine OfferDesk {
  events { FILE(offer: Offer) REFRESH CONFIRM }
  emitted { Booked(cents: number) }
  actions { show(text: string) }
  ruleset incoming(event: FILE) -> Offer | null {
    event.type == "FILE" => event.offer
    _ => null
  }
  initial Waiting
  state Waiting {
    on FILE -> match incoming(event) {
      | { cents, memo } where cents > 0 and memo is string => Reviewing(cents, memo)
      | _ => Invalid
    }
  }
  state Reviewing(cents: number, memo: string) {
    entry show(input.memo)
    on REFRESH -> Reviewing
    on CONFIRM -> Recorded / emit Booked(input.cents)
  }
  final Invalid
  final Recorded
}
