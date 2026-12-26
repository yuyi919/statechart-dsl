// Keys are public seats. Occupants of the fixed role slots are judge-only.
type Seat = 1 | 2 | 3 | 4 | 5 | 6 | 7
type MaybeSeat = Seat | null
type Deal = {
  wolfA: Seat, wolfB: Seat, seer: Seat, witch: Seat,
  hunter: Seat, villageA: Seat, villageB: Seat
}
data Life {
  Slots(wolfA: MaybeSeat, wolfB: MaybeSeat, seer: MaybeSeat, witch: MaybeSeat,
        hunter: MaybeSeat, villageA: MaybeSeat, villageB: MaybeSeat)
}

type NightStage = "pack" | "seer" | "witch" | "dawn"
data Potions { Stock(antidote: boolean, poison: boolean) }
data NightMove { Kill(target: Seat) Inspect(target: Seat) Save Poison(target: Seat) Pass }
data NightReply {
  Hunted(target: Seat, next: NightStage)
  Inspected(target: Seat, wolf: boolean, next: NightStage)
  Brewed(stock: Potions, victim: MaybeSeat, poison: MaybeSeat)
  Rejected
}

type SpeechKind = "open" | "speak" | "pass" | "timeout"
data SpeechReply { Next(seat: Seat) Completed Rejected }

data Voted { Seats(s1: boolean, s2: boolean, s3: boolean, s4: boolean, s5: boolean, s6: boolean, s7: boolean) }
data Counts { Seats(s1: number, s2: number, s3: number, s4: number, s5: number, s6: number, s7: number) }
data BallotBox { Tally(voted: Voted, counts: Counts, peak: number, leader: MaybeSeat, tied: boolean) }
data DayReply {
  Counted(box: BallotBox)
  Exile(seat: Seat, box: BallotBox)
  NoExile(box: BallotBox)
  Rejected
}

type Cause = "night" | "exile" | "shot" | "pass"
type GameResult = "VillageWins" | "WolvesWin" | "Draw"
data Resolution {
  AwaitHunter(survivors: Life)
  Continue(survivors: Life)
  Finished(survivors: Life, result: GameResult)
  Rejected
}
