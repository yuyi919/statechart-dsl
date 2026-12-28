// A seat may combine powers. Neither the seat count nor role names enter the grammar.
type Seat = number
type MaybeSeat = Seat | null
type Faction = "wolf" | "god" | "villager"
type Power = "inspect" | "brew" | "shoot"
type Player = { seat: Seat, role: string, faction: Faction, powers: Power[] }
type Potion = "save" | "poison" | "pass"
type Speech = "speak" | "pass" | "timeout"
type Tally = {
  duplicate: boolean, targetAlive: boolean, remaining: number,
  leader: MaybeSeat, tied: boolean
}
type Census = {
  fallen: MaybeSeat, hunter: boolean, poisoned: boolean, firstSeat: MaybeSeat,
  wolves: number, gods: number, villagers: number
}
type GameResult = "VillageWins" | "WolvesWin" | "Draw"
data Verdict { Shot(by: Seat) End(result: GameResult) Speak(by: Seat) Night }

// The host supplies ordered candidates and aggregates. Only this machine accepts commands.
machine Table {
  output: GameResult
  context {
    day: number = 1 mic: MaybeSeat = null
    seer: MaybeSeat = null witch: MaybeSeat = null gunner: MaybeSeat = null
    fromNight: boolean = true winner: GameResult = "Draw"
  }
  events {
    DEAL(players: Player[])
    KILL(day: number, by: Seat, target: Seat, firstSeer: MaybeSeat, firstWitch: MaybeSeat)
    INSPECT(day: number, by: Seat, target: Seat, wolf: boolean, next: MaybeSeat)
    SAVE(day: number, by: Seat, target: MaybeSeat, next: MaybeSeat)
    POISON(day: number, by: Seat, target: Seat, next: MaybeSeat)
    SKIP(day: number, by: Seat, next: MaybeSeat)
    SPEAK(day: number, by: Seat, text: string, next: MaybeSeat)
    PASS(day: number, by: Seat, next: MaybeSeat)
    TIMEOUT(day: number, by: Seat, next: MaybeSeat)
    VOTE(day: number, by: Seat, target: MaybeSeat, tally: Tally)
    FIRE(day: number, by: Seat, target: Seat)
    HOLSTER(day: number, by: Seat)
    DAWN(victim: MaybeSeat, poisons: Seat[])
    REPORT(census: Census)
  }
  emitted {
    DealCommitted(players: Player[])
    NightStarted(day: number)
    NightActionRecorded(day: number, by: Seat, victim: Seat)
    SeerInspected(day: number, by: Seat, target: Seat, wolf: boolean)
    WitchActed(day: number, by: Seat, potion: Potion, target: MaybeSeat)
    DawnSettled(day: number, victim: MaybeSeat, poisons: Seat[])
    SpeechStarted(day: number, seat: Seat)
    SpeechRecorded(day: number, by: Seat, kind: Speech, text: string, next: MaybeSeat)
    VoteRecorded(day: number, by: Seat, target: MaybeSeat)
    ExileSettled(day: number, target: MaybeSeat)
    HunterCalled(day: number, by: Seat)
    HunterShotSettled(day: number, by: Seat, target: MaybeSeat)
    GameEnded(day: number, result: GameResult)
    // Transient replies to the judge, excluded from the fact log.
    DawnRequested CensusRequested CommandRejected
  }
  guards {
    alive(seat: Seat) packLeader(seat: Seat) wolf(seat: Seat)
    hasAntidote(seat: Seat) hasPoison(seat: Seat)
  }
  predicate stale(sent: number, today: number) { sent != today }
  predicate atSeat(by: Seat, expected: MaybeSeat) { by == expected }
  predicate invalidText(text: string) { text.length < 1 or text.length > 280 }
  predicate duplicate(tally: Tally) { tally.duplicate }
  predicate selfTarget(by: Seat, target: MaybeSeat) { by == target }
  predicate invalidTarget(by: Seat, target: MaybeSeat, tally: Tally) {
    selfTarget(by, target) or (target != null and not tally.targetAlive)
  }
  predicate pending(tally: Tally) { tally.remaining > 0 }
  predicate noExile(tally: Tally) { tally.tied or tally.leader == null }
  predicate canSave(by: Seat, target: MaybeSeat) {
    target != null and not selfTarget(by, target)
  }

  // Poison suppresses gun rights even when the knife hit the very same seat.
  ruleset verdict -> Verdict {
    | event.census is { fallen } where fallen is number and event.census.hunter
        and not event.census.poisoned => Verdict.Shot(fallen)
    | event.census.wolves == 0 and (event.census.gods == 0 or event.census.villagers == 0)
        => Verdict.End("Draw")
    | event.census.wolves == 0 => Verdict.End("VillageWins")
    | event.census.gods == 0 or event.census.villagers == 0 => Verdict.End("WolvesWin")
    | event.census is { firstSeat } where ctx.fromNight and firstSeat is number => Verdict.Speak(firstSeat)
    | _ => Verdict.Night
  }

  initial Waiting
  state Waiting {
    on DEAL -> Play / emit DealCommitted(event.players)
  }
  state Play {
    initial Pack
    on KILL | INSPECT | SAVE | POISON | SKIP | SPEAK | PASS | TIMEOUT | VOTE | FIRE | HOLSTER
      / emit CommandRejected

    state Pack {
      entry emit NightStarted(ctx.day)
      on KILL [not stale(event.day, ctx.day)
        and guard packLeader(event.by) and guard alive(event.target) and !guard wolf(event.target)]
        -> NextSeer assign { seer = event.firstSeer, witch = event.firstWitch }
          / emit NightActionRecorded(ctx.day, event.by, event.target)
    }
    choice NextSeer { match ctx.seer { null => NextWitch | _ => Inspecting } }
    state Inspecting {
      on INSPECT [not stale(event.day, ctx.day) and atSeat(event.by, ctx.seer)
        and not selfTarget(event.by, event.target) and guard alive(event.target)]
        -> NextSeer assign { seer = event.next }
          / emit SeerInspected(ctx.day, event.by, event.target, event.wolf)
    }
    choice NextWitch { match ctx.witch { null => Dawn | _ => Brewing } }
    state Brewing {
      on SAVE | POISON | SKIP [stale(event.day, ctx.day) or not atSeat(event.by, ctx.witch)] / emit CommandRejected
      on SAVE [canSave(event.by, event.target) and guard hasAntidote(event.by)] -> NextWitch assign { witch = event.next }
        / emit WitchActed(ctx.day, event.by, "save", event.target)
      on POISON [!selfTarget(event.by, event.target) and guard alive(event.target) and guard hasPoison(event.by)]
        -> NextWitch assign { witch = event.next }
          / emit WitchActed(ctx.day, event.by, "poison", event.target)
      on SKIP -> NextWitch assign { witch = event.next }
        / emit WitchActed(ctx.day, event.by, "pass", null)
    }
    state Dawn {
      entry emit DawnRequested
      on DAWN -> Resolve assign { fromNight = true }
        / emit DawnSettled(ctx.day, event.victim, event.poisons)
    }

    state Talking {
      on SPEAK | PASS | TIMEOUT [stale(event.day, ctx.day) or not guard alive(event.by)] / emit CommandRejected
      on SPEAK | PASS | TIMEOUT [not atSeat(event.by, ctx.mic)] / emit CommandRejected
      on SPEAK [invalidText(event.text)] / emit CommandRejected
      on SPEAK -> Rotate assign { mic = event.next }
        / emit SpeechRecorded(ctx.day, event.by, "speak", event.text, event.next)
      on PASS -> Rotate assign { mic = event.next }
        / emit SpeechRecorded(ctx.day, event.by, "pass", "", event.next)
      on TIMEOUT -> Rotate assign { mic = event.next }
        / emit SpeechRecorded(ctx.day, event.by, "timeout", "", event.next)
    }
    choice Rotate {
      match ctx.mic { null => Voting | _ => Talking }
    }
    state Voting {
      on VOTE [stale(event.day, ctx.day) or not guard alive(event.by)] / emit CommandRejected
      on VOTE [duplicate(event.tally) or invalidTarget(event.by, event.target, event.tally)] / emit CommandRejected
      on VOTE [pending(event.tally)] / emit VoteRecorded(ctx.day, event.by, event.target)
      on VOTE [noExile(event.tally)] -> Resolve assign { fromNight = false }
        / emit VoteRecorded(ctx.day, event.by, event.target), emit ExileSettled(ctx.day, null)
      on VOTE -> Resolve assign { fromNight = false }
        / emit VoteRecorded(ctx.day, event.by, event.target), emit ExileSettled(ctx.day, event.tally.leader)
    }

    state Resolve {
      entry emit CensusRequested
      on REPORT -> match verdict {
        | Verdict.Shot(by) => Shooting assign { gunner = by } / emit HunterCalled(ctx.day, by)
        | Verdict.End(result) => Ended assign { winner = result } / emit GameEnded(ctx.day, result)
        | Verdict.Speak(by) => Talking assign { mic = by } / emit SpeechStarted(ctx.day, by)
        | Verdict.Night => Pack assign { day = ctx.day + 1 }
      }
    }
    state Shooting {
      on FIRE | HOLSTER [stale(event.day, ctx.day) or not atSeat(event.by, ctx.gunner)] / emit CommandRejected
      on FIRE [guard alive(event.target)] -> Resolve assign { gunner = null }
        / emit HunterShotSettled(ctx.day, event.by, event.target)
      on HOLSTER -> Resolve assign { gunner = null }
        / emit HunterShotSettled(ctx.day, event.by, null)
    }
  }
  final Ended output ctx.winner
}
