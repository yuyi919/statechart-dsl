import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

test.each([
  ['Extract<string | "abc", "abc">', "abc", false],
  ["Extract<Numeric | 42, 42>", 42, false],
  ['Extract<"abc" | number, "abc">', "abc", true],
  ["Exclude<NonNullable<string | null>, string>", "ok", false],
  ["Extract<NonNullable<string | null>, string>", "ok", true],
  ["Extract<string, NonNullable<string | undefined>>", "ok", true],
  ["Awaited<NonNullable<P | null>>", "ok", true],
  ["Awaited<NonNullable<P | null>>", null, false],
  ["Extract<ReadonlyArray<string>, Array<string>>", [], false],
  ["Extract<Array<string>, ReadonlyArray<string>>", ["ok"], true],
  ["Extract<Readonly<string[]>, string[]>", [], false],
  ["Extract<ReadonlySet<string>, Set<string>>", new Set(), false],
  ["Exclude<ReadonlyMap<string, number>, Map<string, number>>", new Map(), true],
] as const)(
  "error utility %s agrees across generated and live guards",
  async (type, x, expected) => {
    const source = `
    type P = Promise<string>
    type Numeric = number
    error Bad(x: ${type})
    machine M {
      events { GO(error: unknown) }
      ruleset ok(event: GO) -> boolean { event.error is Bad(_) => true _ => false }
    }`
    const live = await loadLiveRules(source)
    assert(live.ok, JSON.stringify(live.diagnostics))
    const { Bad, rulesM } = await compileFixture<{
      Bad: { is: (v: unknown) => boolean }
      rulesM: { evalRule_ok: (input: unknown) => boolean }
    }>(source)
    const error = { _tag: "Bad", x }
    const input = { context: {}, event: { type: "GO", error } }
    expect([
      Bad.is(error),
      rulesM.evalRule_ok(input),
      live.bundle.evaluateRuleset("ok", input).value,
    ]).toEqual([expected, expected, expected])
  },
)
