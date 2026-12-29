// Filter a captured value with if. Refine the state context with where.
machine TicketReview {
  context { accepted: string | null = null }
  events { SUBMIT(code: Option<string>) }

  ruleset candidate(event: SUBMIT) -> Option<string> {
    event.code is Option.Some(text) if text.length > 0 => Option.Some(text)
    _ => Option.None
  }

  initial Waiting
  state Waiting {
    on SUBMIT -> match candidate(event) {
      Option.Some(code) if code.length <= 8 => Issued assign { accepted = code }
      _ => Rejected
    }
  }
  state Issued where { accepted: string } { after 1s -> Done }
  final Rejected
  final Done
}
