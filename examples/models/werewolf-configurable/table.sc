type Seat = number
type MaybeSeat = Seat | null
type Speech = "speak" | "pass" | "timeout"
type Tally = {
  duplicate: boolean, targetAlive: boolean, remaining: number,
  leader: MaybeSeat, tied: boolean
}

// The host derives candidates from committed facts. This machine alone accepts them.
machine Table {
  context { day: number = 1 mic: MaybeSeat = null }
  events {
    OPEN(seats: Seat[], firstSeat: Seat)
    SPEAK(day: number, by: Seat, text: string, next: MaybeSeat)
    PASS(day: number, by: Seat, next: MaybeSeat)
    TIMEOUT(day: number, by: Seat, next: MaybeSeat)
    VOTE(day: number, by: Seat, target: MaybeSeat, tally: Tally)
  }
  emitted {
    SpeechStarted(day: number, seats: Seat[], firstSeat: Seat)
    SpeechRecorded(day: number, by: Seat, kind: Speech, text: string, next: MaybeSeat)
    VoteRecorded(day: number, by: Seat, target: MaybeSeat)
    ExileSettled(day: number, target: MaybeSeat)
    CommandRejected
  }
  guards { alive(seat: Seat) }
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

  initial Waiting
  state Waiting {
    on OPEN -> Play assign { mic = event.firstSeat }
      / emit SpeechStarted(ctx.day, event.seats, event.firstSeat)
  }
  state Play {
    initial Talking
    on SPEAK / emit CommandRejected
    on PASS / emit CommandRejected
    on TIMEOUT / emit CommandRejected
    on VOTE / emit CommandRejected

    state Talking {
      on SPEAK [ruleset stale] / emit CommandRejected
      on SPEAK [not alive(event.by)] / emit CommandRejected
      on PASS [ruleset stale] / emit CommandRejected
      on PASS [not alive(event.by)] / emit CommandRejected
      on TIMEOUT [ruleset stale] / emit CommandRejected
      on TIMEOUT [not alive(event.by)] / emit CommandRejected
      on SPEAK [ruleset outOfTurn] / emit CommandRejected
      on PASS [ruleset outOfTurn] / emit CommandRejected
      on TIMEOUT [ruleset outOfTurn] / emit CommandRejected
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
      on VOTE [ruleset stale] / emit CommandRejected
      on VOTE [not alive(event.by)] / emit CommandRejected
      on VOTE [ruleset invalidVote] / emit CommandRejected
      on VOTE [ruleset pending] / emit VoteRecorded(ctx.day, event.by, event.target)
      on VOTE [ruleset noExile] -> Closed
        / emit VoteRecorded(ctx.day, event.by, event.target), emit ExileSettled(ctx.day, null)
      on VOTE -> Closed
        / emit VoteRecorded(ctx.day, event.by, event.target), emit ExileSettled(ctx.day, event.tally.leader)
    }
  }
  final Closed
}
