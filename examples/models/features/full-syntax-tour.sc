/* Complete syntax coverage fixture: exercises every remaining StateClause (.sc) construct
 * including machine-scoped types, array/paren/optional record types, null values & patterns,
 * `not` unary negation, named pattern args, wildcard pattern in match, nested compound states,
 * `exit` hooks, and guarded `after` transitions. */

newtype TicketId = string

data Alert {
  None
  Elevated(level: number, tag: string)
}

type TagList = (string | number)[]
type NoteMeta = { label: string, detail?: string }

machine FullSyntaxTour {
  type LocalMode = "auto" | "manual"

  context {
    ticketId: TicketId = TicketId("tkt_01")
    mode: LocalMode = "auto"
    muted: boolean = false
    locked: boolean = false
    note: string | null = null
    alert: Alert = Alert.None
  }

  events {
    PING(score: number, meta: NoteMeta)
    RESET
  }

  actions {
    onEnterActive
    onExitActive
    logAlert(tag: string)
    requires // Legacy action name at the end of a section.
  }

  guards {
    canAutoRecover
  }

  actors {
    syncRemote(id: TicketId): Promise<TagList>
  }

  facts {
    isActive = not ctx.muted and !ctx.locked
    hasNoNote = ctx.note is null
    isCriticalAlert = ctx.alert is Alert.Elevated(level: 100, tag: _)
  }
  facts(event: PING) {
    shouldEscalate = (facts.isActive and event.score >= 80) or facts.isCriticalAlert
  }

  ruleset severityScore(event: PING) strategy sum -> number {
    | facts.isActive => 10
    | event.score >= 80 => 40
    | ctx.alert is Alert.Elevated(lvl, _) where lvl >= 50 => 30
    _ => 0
  }

  ruleset count(event: PING) strategy count -> number {
    | facts.isActive
    | event.score >= 80
    | ctx.alert is Alert.Elevated(lvl, _) where lvl >= 50
  }

  ruleset peakScore(event: PING) strategy max -> number {
    | event.score > 0 => event.score
    _ => 0
  }

  // A ping moves halfway toward the observed score. Reset drops the old level.
  ruleset scoreDelta(event: PING | RESET) -> number {
    ctx.alert is Alert.Elevated(level, _) where event.type == "PING" => (event.score + level) / 2 - level
    | ctx.alert is Alert.Elevated(level, _) => -level
    | event.type == "PING" => event.score * 0.5
    _ => 0
  }

  ruleset labels(event: PING) strategy collect -> string {
    | facts.hasNoNote => "no_note"
    | facts.shouldEscalate => "escalate"
    _ => "normal"
  }

  ruleset classify(event: PING) -> Alert {
    | facts.shouldEscalate => Alert.Elevated(event.score, event.meta.label)
    _ => Alert.None
  }

  ruleset recoveryAllowed -> boolean {
    | ctx.locked => false
    | ctx.mode == "auto" => true
    _ => false
  }

  initial active

  state active {
    initial monitoring
    entry onEnterActive
    exit onExitActive

    state monitoring {
      on PING -> match classify(event) {
        | Alert.Elevated(_, tag) => escalated / logAlert(tag)
        | _ => monitoring
      }
      after 10s [ruleset recoveryAllowed and guard canAutoRecover] -> idle
    }

    state escalated {
      invoke syncRemote(ctx.ticketId) {
        onDone -> monitoring
        onError -> idle
      }
      on RESET -> monitoring
    }
  }

  state idle {
    on RESET -> active
  }

  final closed
}
