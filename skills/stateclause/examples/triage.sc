data Route { Queue Escalate(score: number) }

machine Triage {
  context { limit: number = 70 }
  events { REPORT(score: number, repeat: boolean) }
  actions { page(score: number) }

  facts(event: REPORT) {
    urgent = facts.high and event.repeat
    high = event.score >= ctx.limit
  }
  ruleset points(event: REPORT) strategy sum -> number {
    | facts.high => 10
    | event.repeat => 2
  }
  ruleset count(event: REPORT) strategy count -> number {
    | facts.high
    | event.repeat
  }
  // Intentional warning. An empty matchedArms distinguishes no sample from a measured zero.
  ruleset peak(event: REPORT) strategy max -> number {
    | facts.high => -2
    | event.repeat => -5
  }
  ruleset labels(event: REPORT) strategy collect -> string[] {
    | facts.high => "high"
    | event.repeat => "repeat"
    | _ => "normal"
  }
  ruleset route(event: REPORT) -> Route {
    | facts.urgent => Route.Escalate(event.score)
    | _ => Route.Queue
  }

  initial Listening
  state Listening {
    on REPORT -> match route(event) {
      | Route.Escalate(n) => Alerted / page(n)
      | Route.Queue => Queued
    }
  }
  final Alerted
  final Queued
}
