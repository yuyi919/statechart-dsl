machine Speed {
  context { scale: number = 0.5 }
  events { SAMPLE(previous: number, current: number, seconds: number) }

  facts(event: SAMPLE) { delta = (event.current - event.previous) * ctx.scale }
  ruleset speed(event: SAMPLE) -> number {
    event.seconds <= 0 => 0
    | facts.delta < 0 => -facts.delta / event.seconds
    _ => facts.delta / event.seconds
  }
}
