data Route { Queue Escalate(score: number) }

machine Triage {
  context { limit: number = 70 }
  events { REPORT(score: number, repeat: boolean) }
  actions { page(score: number) }

  facts {
    urgent = facts.high and event.repeat
    high = event.score >= ctx.limit
  }
  ruleset points strategy sum -> number {
    | facts.high => 10
    | event.repeat => 2
  }
  ruleset count strategy count -> number {
    | facts.high
    | event.repeat
  }
  // Intentional warning. An empty matchedArms distinguishes no sample from a measured zero.
  ruleset peak strategy max -> number {
    | facts.high => -2
    | event.repeat => -5
  }
  ruleset labels strategy collect -> string[] {
    | facts.high => "high"
    | event.repeat => "repeat"
    | _ => "normal"
  }
  ruleset route -> Route {
    | facts.urgent => Route.Escalate(event.score)
    | _ => Route.Queue
  }

  initial Listening
  state Listening {
    on REPORT -> match route {
      | Route.Escalate(n) => Alerted / page(n)
      | Route.Queue => Queued
    }
  }
  final Alerted
  final Queued
}
