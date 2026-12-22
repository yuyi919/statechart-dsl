services { PaymentGateway Standby Audit NotUsed }
error PaymentDeclined(reason: string)
type Declined = { reason: string }

machine PaymentFlow {
  input { id: string }
  context { receipt: string = input.id }
  output: string
  actions { record(error: unknown) }
  actors { charge(id: string): Promise<string> failure Declined requires PaymentGateway, Standby, NotUsed }
  initial charging
  state charging {
    invoke charge(ctx.receipt) {
      onDone -> paid assign { receipt = event.output }
      onError -> failed / record(event.error)
    }
  }
  final paid output ctx.receipt
  final failed output "failed"
}

machine Checkout {
  context { result: string = "pending" }
  output: string
  actions { log requires Audit, NotUsed }
  events { PAY SWITCH CANCEL }
  ruleset pending -> boolean { | ctx.result == "pending" => true | _ => false }
  initial ready
  state ready { on PAY -> charging / log }
  state charging {
    invoke primary: PaymentFlow(id: "one") {
      onDone -> complete assign { result = event.output }
    }
    on SWITCH -> retry
    on CANCEL -> cancelled
  }
  state retry {
    invoke backup: PaymentFlow(id: "two") {
      onDone -> complete assign { result = event.output }
    }
  }
  final complete output ctx.result
  final cancelled output "cancelled"
}

machine Local {
  internalEvents { FINISH }
  guards { allowed }
  delays { retry deadline }
  output: string
  actors { lookup: string }
  initial waiting
  state waiting {
    after retry [allowed] / raise FINISH
    timeout deadline -> expired
    on FINISH -> done
    invoke lookup { onDone -> done }
  }
  final done output "raised"
  final expired output "timeout"
}
