// Judge the whole batch on the original roster before clearing either slot.
machine DeathResolution {
  type Verdict = GameResult | "AwaitHunter" | "Continue" | "Rejected"
  input { life: Life cause: Cause primary: MaybeSeat poison: MaybeSeat }
  context {
    life: Life = input.life
    cause: Cause = input.cause
    decision: Verdict = "Continue"
    primary: MaybeSeat = input.primary
    poison: MaybeSeat = input.poison
  }
  output: Resolution

  facts {
    primaryAlive = ctx.primary != null and
      (ctx.primary == ctx.life.wolfA or ctx.primary == ctx.life.wolfB or ctx.primary == ctx.life.seer
       or ctx.primary == ctx.life.witch or ctx.primary == ctx.life.hunter
       or ctx.primary == ctx.life.villageA or ctx.primary == ctx.life.villageB)
    poisonAlive = ctx.poison != null and
      (ctx.poison == ctx.life.wolfA or ctx.poison == ctx.life.wolfB or ctx.poison == ctx.life.seer
       or ctx.poison == ctx.life.witch or ctx.poison == ctx.life.hunter
       or ctx.poison == ctx.life.villageA or ctx.poison == ctx.life.villageB)
    hunterMayShoot = (ctx.cause == "night" or ctx.cause == "exile")
      and ctx.life.hunter != null and ctx.primary == ctx.life.hunter and ctx.poison != ctx.life.hunter

    wolvesGone = (ctx.life.wolfA == null or ctx.life.wolfA == ctx.primary or ctx.life.wolfA == ctx.poison)
      and (ctx.life.wolfB == null or ctx.life.wolfB == ctx.primary or ctx.life.wolfB == ctx.poison)
    powersGone = (ctx.life.seer == null or ctx.life.seer == ctx.primary or ctx.life.seer == ctx.poison)
      and (ctx.life.witch == null or ctx.life.witch == ctx.primary or ctx.life.witch == ctx.poison)
      and (ctx.life.hunter == null or ctx.life.hunter == ctx.primary or ctx.life.hunter == ctx.poison)
    villagersGone =
      (ctx.life.villageA == null or ctx.life.villageA == ctx.primary or ctx.life.villageA == ctx.poison)
      and (ctx.life.villageB == null or ctx.life.villageB == ctx.primary or ctx.life.villageB == ctx.poison)
    edgeGone = facts.powersGone or facts.villagersGone
  }

  ruleset verdict -> Verdict {
    | ctx.cause != "night" and ctx.poison != null => "Rejected"
    | ctx.cause == "pass" and ctx.primary != null => "Rejected"
    | (ctx.cause == "exile" or ctx.cause == "shot") and ctx.primary == null => "Rejected"
    | ctx.primary != null and not facts.primaryAlive => "Rejected"
    | ctx.poison != null and not facts.poisonAlive => "Rejected"
    | facts.hunterMayShoot => "AwaitHunter"
    | facts.wolvesGone and facts.edgeGone => "Draw"
    | facts.wolvesGone => "VillageWins"
    | facts.edgeGone => "WolvesWin"
    | _ => "Continue"
  }

  // Bind the slots locally so the verdict trace never includes the private roster.
  // A repeated poison target is already absent on the second pass.
  ruleset remove -> Life {
    | ctx.primary == null => ctx.life
    | ctx.life is Life.Slots(a, b, s, w, h, x, y) where a == ctx.primary
        => Life.Slots(null, b, s, w, h, x, y)
    | ctx.life is Life.Slots(a, b, s, w, h, x, y) where b == ctx.primary
        => Life.Slots(a, null, s, w, h, x, y)
    | ctx.life is Life.Slots(a, b, s, w, h, x, y) where s == ctx.primary
        => Life.Slots(a, b, null, w, h, x, y)
    | ctx.life is Life.Slots(a, b, s, w, h, x, y) where w == ctx.primary
        => Life.Slots(a, b, s, null, h, x, y)
    | ctx.life is Life.Slots(a, b, s, w, h, x, y) where h == ctx.primary
        => Life.Slots(a, b, s, w, null, x, y)
    | ctx.life is Life.Slots(a, b, s, w, h, x, y) where x == ctx.primary
        => Life.Slots(a, b, s, w, h, null, y)
    | ctx.life is Life.Slots(a, b, s, w, h, x, y) where y == ctx.primary
        => Life.Slots(a, b, s, w, h, x, null)
    | _ => ctx.life
  }

  initial Judge
  choice Judge {
    match verdict {
      | "Rejected" => Rejected
      | "AwaitHunter" => Primary assign { decision = "AwaitHunter" }
      | "Continue" => Primary assign { decision = "Continue" }
      | "Draw" => Primary assign { decision = "Draw" }
      | "VillageWins" => Primary assign { decision = "VillageWins" }
      | "WolvesWin" => Primary assign { decision = "WolvesWin" }
    }
  }
  // Apply the knife, exile or shot, then reuse the same rule for poison.
  choice Primary {
    match remove {
      | Life.Slots(a, b, s, w, h, x, y)
          => Poison assign { life = Life.Slots(a, b, s, w, h, x, y), primary = ctx.poison }
    }
  }
  choice Poison {
    match remove {
      | Life.Slots(a, b, s, w, h, x, y)
          => Report assign { life = Life.Slots(a, b, s, w, h, x, y) }
    }
  }
  choice Report {
    match ctx.decision {
      | "AwaitHunter" => Hunter
      | "Continue" => Continue
      | "Draw" => Draw
      | "VillageWins" => Village
      | "WolvesWin" => Wolves
      | "Rejected" => Rejected
    }
  }
  final Rejected output Resolution.Rejected
  final Hunter output Resolution.AwaitHunter(ctx.life)
  final Continue output Resolution.Continue(ctx.life)
  final Draw output Resolution.Finished(ctx.life, "Draw")
  final Village output Resolution.Finished(ctx.life, "VillageWins")
  final Wolves output Resolution.Finished(ctx.life, "WolvesWin")
}
