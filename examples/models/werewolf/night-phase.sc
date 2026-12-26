// Resolve one secret move against the same start-of-night roster, including the victim.
machine NightPhase {
  input { life: Life stage: NightStage victim: MaybeSeat stock: Potions by: Seat move: NightMove }
  context {
    life: Life = input.life
    stage: NightStage = input.stage
    victim: MaybeSeat = input.victim
    stock: Potions = input.stock
    by: Seat = input.by
    move: NightMove = input.move
    reply: NightReply = NightReply.Rejected
  }
  output: NightReply

  facts {
    leader = (ctx.by == ctx.life.wolfA and (ctx.life.wolfB == null or ctx.by < ctx.life.wolfB))
          or (ctx.by == ctx.life.wolfB and (ctx.life.wolfA == null or ctx.by < ctx.life.wolfA))
    canKill = ctx.move is NightMove.Kill(t) where
      t == ctx.life.seer or t == ctx.life.witch or t == ctx.life.hunter
      or t == ctx.life.villageA or t == ctx.life.villageB
    targetIsWolf = ctx.move is NightMove.Inspect(t) where t == ctx.life.wolfA or t == ctx.life.wolfB
    canInspect = ctx.move is NightMove.Inspect(t) where
      facts.targetIsWolf or t == ctx.life.witch or t == ctx.life.hunter
      or t == ctx.life.villageA or t == ctx.life.villageB
    witchTurn = ctx.stage == "witch" and ctx.by == ctx.life.witch
    canSave = ctx.victim != null and
      (ctx.victim == ctx.life.seer or ctx.victim == ctx.life.hunter
       or ctx.victim == ctx.life.villageA or ctx.victim == ctx.life.villageB)
    canPoison = ctx.move is NightMove.Poison(t) where
      t == ctx.life.wolfA or t == ctx.life.wolfB or t == ctx.life.seer
      or t == ctx.life.hunter or t == ctx.life.villageA or t == ctx.life.villageB
  }

  // A knife victim can still act. The witch cannot save or poison herself.
  ruleset legalMove -> NightMove | null {
    | ctx.stage == "pack" and facts.leader and facts.canKill => ctx.move
    | ctx.stage == "seer" and ctx.by == ctx.life.seer and facts.canInspect => ctx.move
    | facts.witchTurn and ctx.move is NightMove.Save and ctx.stock.antidote and facts.canSave => ctx.move
    | facts.witchTurn and ctx.stock.poison and facts.canPoison => ctx.move
    | facts.witchTurn and ctx.move is NightMove.Pass => ctx.move
    | _ => null
  }

  initial Resolve
  choice Resolve {
    match legalMove {
      | NightMove.Kill(t) where ctx.life.seer != null
          => Done assign { reply = NightReply.Hunted(t, "seer") }
      | NightMove.Kill(t) where ctx.life.witch != null
          => Done assign { reply = NightReply.Hunted(t, "witch") }
      | NightMove.Kill(t) => Done assign { reply = NightReply.Hunted(t, "dawn") }
      | NightMove.Inspect(t) where ctx.life.witch != null
          => Done assign { reply = NightReply.Inspected(t, facts.targetIsWolf, "witch") }
      | NightMove.Inspect(t) => Done assign { reply = NightReply.Inspected(t, facts.targetIsWolf, "dawn") }
      | NightMove.Save
          => Done assign { reply = NightReply.Brewed(Potions.Stock(false, ctx.stock.poison), null, null) }
      | NightMove.Poison(t)
          => Done assign { reply = NightReply.Brewed(Potions.Stock(ctx.stock.antidote, false), ctx.victim, t) }
      | NightMove.Pass => Done assign { reply = NightReply.Brewed(ctx.stock, ctx.victim, null) }
      | null => Done
    }
  }
  final Done output ctx.reply
}
