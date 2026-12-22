services { Billing Audit }
data LookupError { Unavailable }

machine PaymentCheck {
  context { waitMs: number = 500 }
  actors { lookup: Promise<string> failure LookupError requires Billing, Audit }
  actions { record(receipt: string) requires Audit }
  guards { canRetry }
  delays { retry deadline }

  initial Checking
  state Checking {
    invoke lookup {
      onDone -> Found / record(event.output)
      onError [canRetry] -> Waiting
      onError -> Failed
    }
    timeout deadline -> Failed
  }
  state Waiting {
    after retry -> Checking
  }
  final Found
  final Failed
}
