// Shared inputs for CLI, live and compiled Pure / Effect rule evaluations.
export const totals = `machine Ledger {
  context { n: number = 0 later: number = 0 }
  facts { ready = true }
  ruleset before -> number { _ => 1 }
  ruleset total strategy sum -> number {
    | facts.ready => ctx.n
    | true => ctx.n
    | true => ctx.later
  }
}`
export const overflowInput = { context: { n: 1e308, later: -1e308 } }
export const overflowError = `Expected a finite number at line 7, offset ${totals.indexOf("| true")} (total#1)`

export const outputs = `machine Outputs {
  context { n: number = 0 }
  ruleset direct -> number { _ => ctx.n }
  ruleset list strategy collect -> number[] { _ => ctx.n }
  ruleset total strategy sum -> number { true => ctx.n }
  ruleset peak strategy max -> number { false => 1 _ => ctx.n }
  ruleset literal -> number { _ => -0 }
}`

export const quote = `machine Quote {
  context { n: number = 0 d: number = 0 x: number = 40 rate: Option<number> = Option.None }
  facts {
    base = (ctx.n--1)
    total = -(facts.base + 1.5) * 2 / 4
    flag = not (ctx.n < 0 or ctx.d != 0)
  }
  ruleset discount -> Option<number> {
    ((ctx.rate is Option.Some(x) where x * 2 >= ctx.n)) => Option.Some(x + facts.total)
    _ => Option.None
  }
  ruleset checks strategy collect -> number[] {
    facts.flag or ctx.n / ctx.d > 0 => 6 - 2 - 1 + 8 / 4 * 2
    | false and ctx.n / ctx.d > 0 => ctx.n / ctx.d
    | ctx.n == 2 => -ctx.n + 3 * 0.5
    _ => ctx.n / ctx.d
  }
  ruleset short -> number { true => -ctx.n | ctx.n / ctx.d > 0 => 0 _ => -1 }
}`
export const quoteInput = {
  context: { n: 2, d: 0, x: 40, rate: { _adt: "Option", _tag: "Some", value: 7 } },
}

export const division = `machine Divide {
  events { GO(n: number, d: number, rate: Option<number>) }
  ruleset condition(event: GO) -> number { event.n / event.d > 0 => 1 _ => 0 }
  ruleset filtered(event: GO) -> number {
    (event.rate is Option.Some(x) where x / event.d > 0) => x
    _ => 0
  }
  ruleset nested(event: GO) -> Option<number> { _ => Option.Some(1 + (2 / event.d)) }
}`
export const divideInput = {
  context: {},
  event: { type: "GO", n: 3, d: -0, rate: { _adt: "Option", _tag: "Some", value: 4 } },
}
