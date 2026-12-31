// 情绪模拟引擎前置输入规则（Emotion Intake）
// 演示 facts 派生事实、ruleset 多命中策略（sum / collect / max / first）与 ADT 模式匹配

newtype SpeakerId = string

data StimulusTone {
  Neutral
  Warm(note: string)
  Harsh(severity: number)
}

data EmotionTrigger {
  Calm
  Warmth(reason: string)
  Frustration(reason: string, peak: number)
  Hostility(reason: string)
}

machine EmotionIntakeEngine {
  context {
    speaker: SpeakerId = SpeakerId("user_01")
    trust: number = 35
    fatigue: number = 40
    tone: StimulusTone = StimulusTone.Neutral
  }

  events {
    SET_PROFILE(trust: number, fatigue: number, tone: StimulusTone)
    STIMULUS(kind: string, intensity: number)
    COOL_DOWN
  }

  guards {
    validProfile(trust: number, fatigue: number) {
      trust >= 0 and trust <= 100 and fatigue >= 0 and fatigue <= 100
    }
  }

  actions {
    recordTrigger(reason: string)
    recordPeak(level: number)
  }

  facts {
    isLowTrust = ctx.trust < 30
    isFatigued = ctx.fatigue >= 65
  }
  facts(event: STIMULUS) {
    // 故意乱序声明以体现编译器拓扑排序
    escalated = facts.isHostile and facts.isIntense
    isHostile = event.kind == "insult" or event.kind == "threat"
    isIntense = event.intensity >= 70
    isPositive = event.kind == "praise" or event.kind == "apology"
  }

  ruleset arousalDelta(event: STIMULUS) strategy sum -> number {
    | facts.isHostile                                      => 25
    | facts.isIntense                                      => 15
    | facts.isLowTrust                                     => 10
    | facts.isFatigued                                     => 8
    | ctx.tone is StimulusTone.Harsh(sev) if sev >= 70  => 12
    | facts.isPositive                                     => -18
    _ => 0
  }

  ruleset peakIntensity(event: STIMULUS) strategy max -> number {
    | facts.isHostile => 85
    | facts.isIntense => event.intensity
    | facts.isPositive => 20
    _ => 10
  }

  ruleset tags(event: STIMULUS) strategy collect -> string[] {
    | facts.isHostile  => "hostile"
    | facts.isIntense  => "intense"
    | facts.escalated  => "escalated"
    | facts.isLowTrust => "low_trust"
    | facts.isFatigued => "fatigued"
    | facts.isPositive => "soothing"
    _ => "neutral"
  }

  ruleset evaluateTrigger(event: STIMULUS) -> EmotionTrigger {
    | ctx.tone is StimulusTone.Harsh(sev) if sev >= 85 => EmotionTrigger.Hostility("harsh_tone_override")
    | facts.escalated                                     => EmotionTrigger.Hostility("intense_hostility")
    | facts.isIntense                                     => EmotionTrigger.Frustration("high_intensity", event.intensity)
    | facts.isPositive                                    => EmotionTrigger.Warmth("positive_stimulus")
    _ => EmotionTrigger.Calm
  }

  initial baseline

  state baseline {
    on SET_PROFILE [guard validProfile(event.trust, event.fatigue)]
      assign { trust = event.trust, fatigue = event.fatigue, tone = event.tone }
    on STIMULUS -> match evaluateTrigger(event) {
      | EmotionTrigger.Calm                  => calm
      | EmotionTrigger.Warmth(reason)        => warm / recordTrigger(reason)
      | EmotionTrigger.Frustration(_, peak)  => tense / recordPeak(peak)
      | EmotionTrigger.Hostility(reason)     => defensive / recordTrigger(reason)
    }
  }

  state calm {
    on SET_PROFILE [guard validProfile(event.trust, event.fatigue)]
      assign { trust = event.trust, fatigue = event.fatigue, tone = event.tone }
    on STIMULUS -> match evaluateTrigger(event) {
      | EmotionTrigger.Calm                  => calm
      | EmotionTrigger.Warmth(reason)        => warm / recordTrigger(reason)
      | EmotionTrigger.Frustration(_, peak)  => tense / recordPeak(peak)
      | EmotionTrigger.Hostility(reason)     => defensive / recordTrigger(reason)
    }
    on COOL_DOWN -> baseline
  }

  state warm {
    on SET_PROFILE [guard validProfile(event.trust, event.fatigue)]
      assign { trust = event.trust, fatigue = event.fatigue, tone = event.tone }
    on STIMULUS -> match evaluateTrigger(event) {
      | EmotionTrigger.Calm                  => calm
      | EmotionTrigger.Warmth(reason)        => warm / recordTrigger(reason)
      | EmotionTrigger.Frustration(_, peak)  => tense / recordPeak(peak)
      | EmotionTrigger.Hostility(reason)     => defensive / recordTrigger(reason)
    }
    on COOL_DOWN -> baseline
  }

  state tense {
    on COOL_DOWN -> baseline
    on SET_PROFILE [guard validProfile(event.trust, event.fatigue)]
      assign { trust = event.trust, fatigue = event.fatigue, tone = event.tone }
    on STIMULUS -> match evaluateTrigger(event) {
      | EmotionTrigger.Calm                  => calm
      | EmotionTrigger.Warmth(reason)        => warm / recordTrigger(reason)
      | EmotionTrigger.Frustration(_, peak)  => tense / recordPeak(peak)
      | EmotionTrigger.Hostility(reason)     => defensive / recordTrigger(reason)
    }
  }

  state defensive {
    on COOL_DOWN -> baseline
    on SET_PROFILE [guard validProfile(event.trust, event.fatigue)]
      assign { trust = event.trust, fatigue = event.fatigue, tone = event.tone }
    on STIMULUS -> match evaluateTrigger(event) {
      | EmotionTrigger.Calm                  => calm
      | EmotionTrigger.Warmth(reason)        => warm / recordTrigger(reason)
      | EmotionTrigger.Frustration(_, peak)  => tense / recordPeak(peak)
      | EmotionTrigger.Hostility(reason)     => defensive / recordTrigger(reason)
    }
  }
}
