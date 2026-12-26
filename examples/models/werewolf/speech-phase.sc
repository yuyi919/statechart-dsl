machine SpeechPhase {
  input { life: Life current: MaybeSeat by: MaybeSeat kind: SpeechKind size: number }
  output: SpeechReply
  context {
    life: Life = input.life
    current: MaybeSeat = input.current
    by: MaybeSeat = input.by
    kind: SpeechKind = input.kind
    size: number = input.size
    reply: SpeechReply = SpeechReply.Completed
  }

  facts {
    opening = ctx.kind == "open" and ctx.current == null and ctx.by == null and ctx.size == 0
    atMic = ctx.by != null and ctx.by == ctx.current and (
      ctx.by == ctx.life.wolfA or ctx.by == ctx.life.wolfB or ctx.by == ctx.life.seer or
      ctx.by == ctx.life.witch or ctx.by == ctx.life.hunter or
      ctx.by == ctx.life.villageA or ctx.by == ctx.life.villageB
    )
    spoken = ctx.kind == "speak" and ctx.size >= 1 and ctx.size <= 280
    silent = (ctx.kind == "pass" or ctx.kind == "timeout") and ctx.size == 0
    valid = facts.opening or (facts.atMic and (facts.spoken or facts.silent))
  }

  // The highest negative seat picks the smallest remaining number, regardless of role.
  // Zero is the no-hit fallback, never a candidate. There is no second lap.
  ruleset priority strategy max -> number {
    | ctx.life is Life.Slots(wolfA: s) where s is number and (facts.opening or s > ctx.current) => -s
    | ctx.life is Life.Slots(wolfB: s) where s is number and (facts.opening or s > ctx.current) => -s
    | ctx.life is Life.Slots(seer: s) where s is number and (facts.opening or s > ctx.current) => -s
    | ctx.life is Life.Slots(witch: s) where s is number and (facts.opening or s > ctx.current) => -s
    | ctx.life is Life.Slots(hunter: s) where s is number and (facts.opening or s > ctx.current) => -s
    | ctx.life is Life.Slots(villageA: s) where s is number and (facts.opening or s > ctx.current) => -s
    | ctx.life is Life.Slots(villageB: s) where s is number and (facts.opening or s > ctx.current) => -s
    | _ => 0
  }

  initial Advance
  choice Advance {
    match priority {
      | _ where not facts.valid => Rejected
      | -1 => Done assign { reply = SpeechReply.Next(1) }
      | -2 => Done assign { reply = SpeechReply.Next(2) }
      | -3 => Done assign { reply = SpeechReply.Next(3) }
      | -4 => Done assign { reply = SpeechReply.Next(4) }
      | -5 => Done assign { reply = SpeechReply.Next(5) }
      | -6 => Done assign { reply = SpeechReply.Next(6) }
      | -7 => Done assign { reply = SpeechReply.Next(7) }
      | _ => Done
    }
  }
  final Done output ctx.reply
  final Rejected output SpeechReply.Rejected
}
