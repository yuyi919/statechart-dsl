import { createRequire } from "node:module"
import { join } from "node:path"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, type LiveEvalInput } from "../src/browser.js"
import { compileDualFixture } from "./dual-fixture.js"

const source = `error Timeout
error Denied(reason: string)
type Failure = Denied | Timeout
machine Probe {
  events { TEST(reply: Result<string, Failure>, score: number) EMPTY }
  facts(event: TEST | EMPTY) { sample = event.score }
  ruleset peak(event: TEST | EMPTY) strategy max -> number { facts.sample > 0 => -2 | facts.sample > 1 => -5 }
  ruleset reason(event: TEST | EMPTY) -> string {
    event.reply is Result.Err(Timeout()) => "expired"
    | event.reply is Result.Err(Denied(msg)) where msg != "" => msg
    _ => "other"
  }
  ruleset original(event: TEST | EMPTY) -> Failure { event.reply is Result.Err(Timeout) => Timeout _ => Timeout() }
  ruleset required(event: TEST | EMPTY) -> Option<number> { _ => Option.Some(facts.sample) }
  initial Ready
  state Ready { on TEST -> Ready on EMPTY -> Ready }
}`

type Rules = Record<string, (input: LiveEvalInput) => unknown>

test("diagnostics preserve live, Pure and Effect traces and required-value checks", async ({
  onTestFinished,
}) => {
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  expect(live.warnings.map((d) => String(d.code)).sort((a, b) => a.localeCompare(b))).toEqual([
    "ambiguous-error-binding",
    "max-without-fallback",
    "missing-event-field",
  ])
  const dest = await compileDualFixture(source, onTestFinished)
  const targets = ["index", "effect"].map(
    (name) => createRequire(import.meta.url)(join(dest, "src", name + ".js")).rulesProbe as Rules,
  )
  const denied = { _tag: "Denied", reason: "blocked" }
  const input = {
    context: {},
    event: { type: "TEST", score: 2, reply: { _adt: "Result", _tag: "Err", error: denied } },
  }
  const empty = { context: {}, event: { type: "EMPTY" } }
  for (const [rule, sample, expected] of [
    ["original", input, denied],
    ["reason", input, "blocked"],
    ["peak", input, -2],
    ["peak", empty, 0],
  ] as const) {
    const trace = live.bundle.evaluateRuleset(rule, sample)
    expect(trace.value).toEqual(expected)
    const matchedArms = trace.matchedArms.map(
      ({ armIndex, ruleId, wildcard, bindings, result }) => ({
        armIndex,
        ruleId,
        wildcard,
        bindings,
        result,
      }),
    )
    if (sample === empty) expect(matchedArms).toEqual([])
    for (const rules of targets)
      expect(rules[`evalRule_${rule}WithTrace`]!(sample)).toMatchObject({
        value: expected,
        matchedArms,
        facts: trace.facts,
      })
  }
  const error = new TypeError("Missing required value: required#0 facts.sample")
  expect(() => live.bundle.evaluateRuleset("required", empty)).toThrow(error)
  for (const rules of targets) expect(() => rules.evalRule_required!(empty)).toThrow(error)
}, 30000)
