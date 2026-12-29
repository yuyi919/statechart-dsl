// Only this actor accepts commands. The caller authenticates seats and owns the clock.
machine WerewolfGame {
  input { deal: Deal }
  output: GameResult
  context {
    deal: Deal = input.deal
    life: Life = Life.Slots(input.deal.wolfA, input.deal.wolfB, input.deal.seer,
      input.deal.witch, input.deal.hunter, input.deal.villageA, input.deal.villageB)
    day: number = 1
    stock: Potions = Potions.Stock(true, true)
    stage: NightStage = "pack"
    primary: MaybeSeat = null
    poison: MaybeSeat = null
    origin: Cause = "night"
    gunner: MaybeSeat = null
    finished: boolean = false
    winner: GameResult = "Draw"
  }
  events {
    START
    NIGHT(day: number, by: Seat, move: NightMove)
    SPEAK(day: number, by: Seat, text: string)
    PASS(day: number, by: Seat)
    TIMEOUT(day: number, by: Seat)
    VOTE(day: number, by: Seat, target: MaybeSeat)
    FIRE(day: number, by: Seat, target: Seat)
    HOLSTER(day: number, by: Seat)
  }
  internalEvents { PUBLISH ADVANCE }
  // This complete stream stays on the judge's side. Only projections go to players.
  emitted {
    DealCommitted(deal: Deal, stock: Potions)
    NightStarted(day: number)
    NightActionRecorded(day: number, by: Seat, victim: Seat, witch: MaybeSeat, next: NightStage)
    SeerInspected(day: number, by: Seat, target: Seat, wolf: boolean, next: NightStage)
    WitchActed(day: number, by: Seat, move: NightMove, stock: Potions)
    DawnSettled(day: number, victim: MaybeSeat, poison: MaybeSeat, survivors: Life, gunner: MaybeSeat)
    SpeechStarted(day: number, seat: Seat)
    SpeechRecorded(day: number, by: Seat, kind: SpeechKind, text: string, next: MaybeSeat)
    VoteRecorded(day: number, by: Seat, target: MaybeSeat, box: BallotBox)
    ExileSettled(day: number, target: MaybeSeat, survivors: Life, gunner: MaybeSeat)
    HunterShotSettled(day: number, by: Seat, target: MaybeSeat, survivors: Life)
    GameEnded(day: number, result: GameResult)
    // A receipt, never a fact. No hidden cause is sent back.
    CommandRejected
    ProtocolFailed
  }

  ruleset distinctSeats -> boolean {
    | ctx.deal.wolfA == ctx.deal.wolfB or ctx.deal.wolfA == ctx.deal.seer
      or ctx.deal.wolfA == ctx.deal.witch or ctx.deal.wolfA == ctx.deal.hunter
      or ctx.deal.wolfA == ctx.deal.villageA or ctx.deal.wolfA == ctx.deal.villageB => false
    | ctx.deal.wolfB == ctx.deal.seer or ctx.deal.wolfB == ctx.deal.witch
      or ctx.deal.wolfB == ctx.deal.hunter or ctx.deal.wolfB == ctx.deal.villageA
      or ctx.deal.wolfB == ctx.deal.villageB => false
    | ctx.deal.seer == ctx.deal.witch or ctx.deal.seer == ctx.deal.hunter
      or ctx.deal.seer == ctx.deal.villageA or ctx.deal.seer == ctx.deal.villageB => false
    | ctx.deal.witch == ctx.deal.hunter or ctx.deal.witch == ctx.deal.villageA
      or ctx.deal.witch == ctx.deal.villageB => false
    | ctx.deal.hunter == ctx.deal.villageA or ctx.deal.hunter == ctx.deal.villageB
      or ctx.deal.villageA == ctx.deal.villageB => false
    | _ => true
  }
  ruleset today(event: NIGHT | SPEAK | PASS | TIMEOUT | VOTE) -> boolean { event.day == ctx.day => true | _ => false }
  ruleset authorizedHunter(event: FIRE | HOLSTER) -> boolean {
    | event.day == ctx.day and event.by == ctx.gunner => true
    | _ => false
  }
  ruleset fromNight -> boolean { ctx.origin == "night" => true | _ => false }
  ruleset over -> boolean { ctx.finished => true | _ => false }

  initial Waiting
  state Waiting {
    on START [ruleset distinctSeats] -> Play / emit DealCommitted(ctx.deal, ctx.stock)
    on START / emit CommandRejected
  }
  state Play {
    // Unhandled or stale commands bubble here. No transition, no fact.
    initial BeginNight
    on START / emit CommandRejected
    on NIGHT / emit CommandRejected
    on SPEAK / emit CommandRejected
    on PASS / emit CommandRejected
    on TIMEOUT / emit CommandRejected
    on VOTE / emit CommandRejected
    on FIRE / emit CommandRejected
    on HOLSTER / emit CommandRejected

    state BeginNight {
      entry emit NightStarted(ctx.day), raise ADVANCE
      on ADVANCE -> Night
    }
    state Night {
      on NIGHT [ruleset today(event)] -> CheckNight(event.by, event.move)
    }
    state CheckNight(by: Seat, move: NightMove) {
      invoke night: NightPhase(life: ctx.life, stage: ctx.stage, victim: ctx.primary,
          stock: ctx.stock, by: input.by, move: input.move) {
        onDone -> match event.output {
          | NightReply.Hunted(target, next) => NextNightAction assign { primary = target, stage = next }
              / emit NightActionRecorded(ctx.day, input.by, target, ctx.life.witch, next)
          | NightReply.Inspected(target, wolf, next) => NextNightAction assign { stage = next }
              / emit SeerInspected(ctx.day, input.by, target, wolf, next)
          | NightReply.Brewed(stock, victim, poison) => Resolve assign {
              stock = stock, primary = victim, poison = poison, origin = "night"
            } / emit WitchActed(ctx.day, input.by, input.move, stock)
          | NightReply.Rejected => Night / emit CommandRejected
        }
        onError -> Fault / emit ProtocolFailed
      }
    }
    choice NextNightAction {
      match ctx.stage {
        | "dawn" => Resolve assign { origin = "night" }
        | _ => Night
      }
    }

    state OpenSpeech {
      invoke speech: SpeechPhase(life: ctx.life, current: null, by: null, kind: "open", size: 0) {
        onDone -> match event.output {
          | SpeechReply.Next(seat) => Talking(seat) / emit SpeechStarted(ctx.day, seat)
          | _ => Fault / emit ProtocolFailed
        }
        onError -> Fault / emit ProtocolFailed
      }
    }
    state Talking(mic: Seat) {
      on SPEAK [ruleset today(event)] -> CheckSpeech(input.mic, event.by, "speak", event.text)
      on PASS [ruleset today(event)] -> CheckSpeech(input.mic, event.by, "pass", "")
      on TIMEOUT [ruleset today(event)] -> CheckSpeech(input.mic, event.by, "timeout", "")
    }
    // The text lives only in this state input. Even the child gets just a length.
    state CheckSpeech(mic: Seat, by: Seat, kind: SpeechKind, text: string) {
      invoke speech: SpeechPhase(life: ctx.life, current: input.mic, by: input.by,
          kind: input.kind, size: input.text.length) {
        onDone -> match event.output {
          | SpeechReply.Next(seat) => Talking(seat)
              / emit SpeechRecorded(ctx.day, input.by, input.kind, input.text, seat)
          | SpeechReply.Completed => Voting(BallotBox.Tally(
              Voted.Seats(false, false, false, false, false, false, false),
              Counts.Seats(0, 0, 0, 0, 0, 0, 0), 0, null, false))
              / emit SpeechRecorded(ctx.day, input.by, input.kind, input.text, null)
          | SpeechReply.Rejected => Talking(input.mic) / emit CommandRejected
        }
        onError -> Fault / emit ProtocolFailed
      }
    }
    state Voting(box: BallotBox) {
      on VOTE [ruleset today(event)] -> CheckVote(input.box, event.by, event.target)
    }
    state CheckVote(box: BallotBox, by: Seat, target: MaybeSeat) {
      invoke vote: DayPhase(life: ctx.life, box: input.box, by: input.by, target: input.target) {
        onDone -> match event.output {
          | DayReply.Counted(box) => Voting(box)
              / emit VoteRecorded(ctx.day, input.by, input.target, box)
          | DayReply.Exile(seat, box) => Resolve assign { origin = "exile", primary = seat, poison = null }
              / emit VoteRecorded(ctx.day, input.by, input.target, box)
          | DayReply.NoExile(box) => Advance assign { origin = "exile" }
              / emit VoteRecorded(ctx.day, input.by, input.target, box),
                emit ExileSettled(ctx.day, null, ctx.life, null)
          | DayReply.Rejected => Voting(input.box) / emit CommandRejected
        }
        onError -> Fault / emit ProtocolFailed
      }
    }

    // Both a night batch and an exile share this path. Publish once per batch.
    state Resolve {
      invoke settle: DeathResolution(life: ctx.life, cause: ctx.origin, primary: ctx.primary,
          poison: ctx.poison) {
        onDone -> match event.output {
          | Resolution.AwaitHunter(living) => Publish assign { life = living, gunner = ctx.deal.hunter }
          | Resolution.Continue(living) => Publish assign { life = living }
          | Resolution.Finished(living, result) => Publish assign { life = living, winner = result, finished = true }
          | Resolution.Rejected => Fault / emit ProtocolFailed
        }
        onError -> Fault / emit ProtocolFailed
      }
    }
    state Publish {
      entry raise PUBLISH
      on PUBLISH [ruleset fromNight] -> CheckHunter
        / emit DawnSettled(ctx.day, ctx.primary, ctx.poison, ctx.life, ctx.gunner)
      on PUBLISH -> CheckHunter / emit ExileSettled(ctx.day, ctx.primary, ctx.life, ctx.gunner)
    }
    choice CheckHunter {
      match ctx.gunner {
        | null => Advance
        | _ => AwaitShot assign { gunner = ctx.deal.hunter }
      }
    }
    state AwaitShot where { gunner: Seat } {
      on FIRE [ruleset authorizedHunter(event)] -> CheckShot("shot", event.target)
      on HOLSTER [ruleset authorizedHunter(event)] -> CheckShot("pass", null)
    }
    state CheckShot(cause: Cause, target: MaybeSeat) {
      invoke settle: DeathResolution(life: ctx.life, cause: input.cause,
          primary: input.target, poison: null) {
        onDone -> match event.output {
          | Resolution.Rejected => AwaitShot assign { gunner = ctx.deal.hunter } / emit CommandRejected
          | Resolution.Continue(living) => Advance assign { life = living, gunner = null }
              / emit HunterShotSettled(ctx.day, ctx.deal.hunter, input.target, living)
          | Resolution.Finished(living, result) => Advance assign {
              life = living, gunner = null, winner = result, finished = true
            } / emit HunterShotSettled(ctx.day, ctx.deal.hunter, input.target, living)
          | Resolution.AwaitHunter(_) => Fault / emit ProtocolFailed
        }
        onError -> Fault / emit ProtocolFailed
      }
    }
    state Advance {
      entry raise ADVANCE
      on ADVANCE [ruleset over] -> Ended / emit GameEnded(ctx.day, ctx.winner)
      on ADVANCE [ruleset fromNight] -> OpenSpeech
      on ADVANCE -> BeginNight assign {
        day = ctx.day + 1, stage = "pack", primary = null, poison = null
      }
    }
    // Impossible child outcomes are protocol faults, not player rejections.
    final Fault
  }
  final Ended output ctx.winner
}
