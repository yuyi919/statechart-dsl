machine DayPhase {
  input { life: Life box: BallotBox by: Seat target: MaybeSeat }
  output: DayReply
  context {
    life: Life = input.life
    box: BallotBox = input.box
    by: Seat = input.by
    target: MaybeSeat = input.target
    reply: DayReply = DayReply.Rejected
  }
  data Ballot { Invalid Abstain Vote(total: number, counts: Counts) }

  facts {
    voterAlive = ctx.by == ctx.life.wolfA or ctx.by == ctx.life.wolfB or
      ctx.by == ctx.life.seer or ctx.by == ctx.life.witch or ctx.by == ctx.life.hunter or
      ctx.by == ctx.life.villageA or ctx.by == ctx.life.villageB
    targetAlive = ctx.target != null and (
      ctx.target == ctx.life.wolfA or ctx.target == ctx.life.wolfB or
      ctx.target == ctx.life.seer or ctx.target == ctx.life.witch or ctx.target == ctx.life.hunter or
      ctx.target == ctx.life.villageA or ctx.target == ctx.life.villageB
    )

    voted = ctx.box.voted
    duplicate = (ctx.by == 1 and facts.voted.s1) or (ctx.by == 2 and facts.voted.s2) or
      (ctx.by == 3 and facts.voted.s3) or (ctx.by == 4 and facts.voted.s4) or
      (ctx.by == 5 and facts.voted.s5) or (ctx.by == 6 and facts.voted.s6) or
      (ctx.by == 7 and facts.voted.s7)
    v1 = facts.voted.s1 or ctx.by == 1
    v2 = facts.voted.s2 or ctx.by == 2
    v3 = facts.voted.s3 or ctx.by == 3
    v4 = facts.voted.s4 or ctx.by == 4
    v5 = facts.voted.s5 or ctx.by == 5
    v6 = facts.voted.s6 or ctx.by == 6
    v7 = facts.voted.s7 or ctx.by == 7
    proposed = Voted.Seats(facts.v1, facts.v2, facts.v3, facts.v4, facts.v5, facts.v6, facts.v7)

    n1 = ctx.box.counts.s1
    n2 = ctx.box.counts.s2
    n3 = ctx.box.counts.s3
    n4 = ctx.box.counts.s4
    n5 = ctx.box.counts.s5
    n6 = ctx.box.counts.s6
    n7 = ctx.box.counts.s7
  }

  ruleset ballot -> Ballot {
    | not facts.voterAlive or facts.duplicate or ctx.target == ctx.by => Ballot.Invalid
    | ctx.target == null => Ballot.Abstain
    | not facts.targetAlive => Ballot.Invalid
    | ctx.target == 1 => Ballot.Vote(facts.n1 + 1,
        Counts.Seats(facts.n1 + 1, facts.n2, facts.n3, facts.n4, facts.n5, facts.n6, facts.n7))
    | ctx.target == 2 => Ballot.Vote(facts.n2 + 1,
        Counts.Seats(facts.n1, facts.n2 + 1, facts.n3, facts.n4, facts.n5, facts.n6, facts.n7))
    | ctx.target == 3 => Ballot.Vote(facts.n3 + 1,
        Counts.Seats(facts.n1, facts.n2, facts.n3 + 1, facts.n4, facts.n5, facts.n6, facts.n7))
    | ctx.target == 4 => Ballot.Vote(facts.n4 + 1,
        Counts.Seats(facts.n1, facts.n2, facts.n3, facts.n4 + 1, facts.n5, facts.n6, facts.n7))
    | ctx.target == 5 => Ballot.Vote(facts.n5 + 1,
        Counts.Seats(facts.n1, facts.n2, facts.n3, facts.n4, facts.n5 + 1, facts.n6, facts.n7))
    | ctx.target == 6 => Ballot.Vote(facts.n6 + 1,
        Counts.Seats(facts.n1, facts.n2, facts.n3, facts.n4, facts.n5, facts.n6 + 1, facts.n7))
    | ctx.target == 7 => Ballot.Vote(facts.n7 + 1,
        Counts.Seats(facts.n1, facts.n2, facts.n3, facts.n4, facts.n5, facts.n6, facts.n7 + 1))
    | _ => Ballot.Invalid
  }

  // Life is fixed while this box is open. Vacancies and valid voters are disjoint.
  ruleset accountedFor strategy count -> number {
    | ctx.life.wolfA == null
    | ctx.life.wolfB == null
    | ctx.life.seer == null
    | ctx.life.witch == null
    | ctx.life.hunter == null
    | ctx.life.villageA == null
    | ctx.life.villageB == null
    | ctx.box.voted.s1
    | ctx.box.voted.s2
    | ctx.box.voted.s3
    | ctx.box.voted.s4
    | ctx.box.voted.s5
    | ctx.box.voted.s6
    | ctx.box.voted.s7
  }

  initial Record
  choice Record {
    match ballot {
      | Ballot.Invalid => Done
      | Ballot.Abstain => Check assign {
          box = BallotBox.Tally(facts.proposed, ctx.box.counts, ctx.box.peak, ctx.box.leader, ctx.box.tied)
        }
      | Ballot.Vote(n, counts) where n > ctx.box.peak => Check assign {
          box = BallotBox.Tally(facts.proposed, counts, n, ctx.target, false)
        }
      // On a tie retain the first seat to reach the peak for the audit log.
      | Ballot.Vote(n, counts) where n == ctx.box.peak => Check assign {
          box = BallotBox.Tally(facts.proposed, counts, n, ctx.box.leader, true)
        }
      | Ballot.Vote(_, counts) => Check assign {
          box = BallotBox.Tally(facts.proposed, counts, ctx.box.peak, ctx.box.leader, ctx.box.tied)
        }
    }
  }
  choice Check {
    match accountedFor {
      | 7 => Close
      | _ => Counted
    }
  }
  choice Close {
    match ctx.box {
      | BallotBox.Tally(leader: seat, tied: false) where seat is number
        => Done assign { reply = DayReply.Exile(seat, ctx.box) }
      | _ => NoExile
    }
  }
  final Counted output DayReply.Counted(ctx.box)
  final NoExile output DayReply.NoExile(ctx.box)
  final Done output ctx.reply
}
