machine ReviewQueue {
  events { SUBMIT(amount: number) RETRY(amount: number) CANCEL }
  context { limit: number = 500 }

  facts { enabled = ctx.limit > 0 }
  facts(event: SUBMIT | RETRY) { over = event.amount > ctx.limit }

  ruleset available -> boolean { _ => facts.enabled }
  ruleset manual(event: SUBMIT | RETRY) -> boolean {
    facts.enabled and facts.over => true
    _ => false
  }
  ruleset original(event: SUBMIT) -> number { _ => event.amount }

  initial Waiting
  state Waiting {
    on SUBMIT | RETRY [ruleset manual(event)] -> Review
    on SUBMIT | RETRY -> Approved
    on CANCEL -> Closed
  }
  final Review
  final Approved
  final Closed
}
