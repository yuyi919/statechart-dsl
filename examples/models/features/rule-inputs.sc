// One policy record can be varied independently of the current request.
type ReviewPolicy = { enabled: boolean, limit: number }
data Lane { Express Manual }

machine ReviewDesk {
  input { policy: ReviewPolicy }
  context { policy: ReviewPolicy = input.policy }
  events { APPLY(total: number) RETRY(total: number) }

  facts(event: APPLY | RETRY) { amount = event.total }
  ruleset open(policy: ReviewPolicy) { _ => policy.enabled }
  ruleset route(event: APPLY | RETRY, policy: ReviewPolicy) {
    facts.amount <= policy.limit => Lane.Express
    _ => Lane.Manual
  }
  ruleset reasons(event: APPLY | RETRY, policy: ReviewPolicy) strategy collect -> string[] {
    not policy.enabled => "paused"
    | facts.amount > policy.limit => "over limit"
  }

  initial Ready
  state Ready {
    on APPLY | RETRY [not ruleset open(ctx.policy)] -> Paused
    on APPLY -> match route(event, ctx.policy) {
      Lane.Express => Approved
      | Lane.Manual => Review
    }
    on RETRY -> Decide
  }
  choice Decide {
    match route(event, ctx.policy) {
      Lane.Express => Approved
      | Lane.Manual => Review
    }
  }
  final Approved
  final Paused
  final Review
}
