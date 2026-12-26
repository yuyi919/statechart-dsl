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
  ruleset stale -> boolean { event.day != ctx.day => true | _ => false }
  ruleset outOfTurn -> boolean { event.by != ctx.mic => true | _ => false }
  ruleset invalidText -> boolean {
    event.text.length < 1 or event.text.length > 280 => true
    _ => false
  }
  ruleset invalidVote -> boolean {
    event.tally.duplicate or event.by == event.target => true
    | event.target != null and not event.tally.targetAlive => true
    _ => false
  }
  ruleset pending -> boolean { event.tally.remaining > 0 => true | _ => false }
  ruleset noExile -> boolean { event.tally.tied or event.tally.leader == null => true | _ => false }
  ruleset seerTurn -> boolean { event.by == ctx.seer and event.by != event.target => true | _ => false }
  ruleset wrongWitch -> boolean { event.by != ctx.witch => true | _ => false }
  ruleset canSave -> boolean { event.target != null and event.by != event.target => true | _ => false }
  ruleset selfTarget -> boolean { event.by == event.target => true | _ => false }
  ruleset gunnerTurn -> boolean { event.by == ctx.gunner => true | _ => false }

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
      on KILL [not ruleset stale and packLeader(event.by) and alive(event.target) and !wolf(event.target)]
        -> NextSeer assign { seer = event.firstSeer, witch = event.firstWitch }
          / emit NightActionRecorded(ctx.day, event.by, event.target)
    }
    choice NextSeer { match ctx.seer { null => NextWitch | _ => Inspecting } }
    state Inspecting {
      on INSPECT [not ruleset stale and ruleset seerTurn and alive(event.target)]
        -> NextSeer assign { seer = event.next }
          / emit SeerInspected(ctx.day, event.by, event.target, event.wolf)
    }
    choice NextWitch { match ctx.witch { null => Dawn | _ => Brewing } }
    state Brewing {
      on SAVE | POISON | SKIP [ruleset stale or ruleset wrongWitch] / emit CommandRejected
      on SAVE [ruleset canSave and hasAntidote(event.by)] -> NextWitch assign { witch = event.next }
        / emit WitchActed(ctx.day, event.by, "save", event.target)
      on POISON [!ruleset selfTarget and alive(event.target) and hasPoison(event.by)]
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
      on SPEAK | PASS | TIMEOUT [ruleset stale or not alive(event.by)] / emit CommandRejected
      on SPEAK | PASS | TIMEOUT [ruleset outOfTurn] / emit CommandRejected
      on SPEAK [ruleset invalidText] / emit CommandRejected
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
      on VOTE [ruleset stale or not alive(event.by)] / emit CommandRejected
      on VOTE [ruleset invalidVote] / emit CommandRejected
      on VOTE [ruleset pending] / emit VoteRecorded(ctx.day, event.by, event.target)
      on VOTE [ruleset noExile] -> Resolve assign { fromNight = false }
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
      on FIRE | HOLSTER [ruleset stale or not ruleset gunnerTurn] / emit CommandRejected
      on FIRE [alive(event.target)] -> Resolve assign { gunner = null }
        / emit HunterShotSettled(ctx.day, event.by, event.target)
      on HOLSTER -> Resolve assign { gunner = null }
        / emit HunterShotSettled(ctx.day, event.by, null)
    }
  }
  final Ended output ctx.winner
}
