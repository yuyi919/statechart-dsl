machine ExpenseReview {
  context { limit: number = 500 }
  events { SUBMIT(amount: number) RETRY }
  guards { isLocked hasReceipt exempt(amount: number) canRetry }

  facts { overLimit = event.amount > ctx.limit }
  ruleset needsReview -> boolean {
    | event.type == "SUBMIT" and facts.overLimit => true
    | _ => false
  }

  initial Editing
  state Editing {
    on SUBMIT [guard isLocked or not (guard hasReceipt or guard exempt(event.amount))] -> Blocked
    on SUBMIT [ruleset needsReview] -> Manual
    on SUBMIT -> Approved
  }
  state Blocked {
    on RETRY [guard canRetry and !guard isLocked] -> Editing
  }
  final Manual
  final Approved
}
