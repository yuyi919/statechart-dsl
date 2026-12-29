import { assert, expect, test, vi } from "vite-plus/test"
import { createActor, type AnyStateMachine } from "xstate"
import { loadLiveRules, RuleStepLimitError, type LiveEvalInput } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

const reply = "Result<string, PaymentDeclined | Timeout>"
const sugar = "-> string fails PaymentDeclined | Timeout"

function payment(signature: string) {
  return `
error PaymentDeclined(reason: string)
error Timeout
machine Pay {
  context { reply: ${reply} = Result.Err(Timeout()) selected: string = "" }
  events { SET(reply: ${reply}) CHECK NEXT SEND(reason: string) }
  ruleset pay ${signature} {
    | ctx.reply is Result.Ok(id) => Result.Ok(id)
    | ctx.reply is Result.Err(PaymentDeclined(reason)) => Result.Err(PaymentDeclined(reason))
    | ctx.reply is Result.Err(Timeout()) => Result.Err(Timeout())
    _ => ctx.reply
  }
  ruleset partial(event: CHECK | SEND) ${signature} {
    | event.type == "SEND" => Result.Err(PaymentDeclined(event.reason))
  }
  ruleset required(event: CHECK | SEND) ${signature} { _ => Result.Ok(event.reason) }
  ruleset history(event: CHECK) strategy collect -> ${reply}[] {
    | event.type == "CHECK" => Result.Err(Timeout())
    | event.type == "CHECK" => Result.Ok("paid")
    | event.type == "CHECK" => Result.Err(Timeout())
  }
  initial Idle
  state Idle {
    on SET -> Idle assign { reply = event.reply }
    on CHECK -> match pay {
      | Result.Ok(id) => Ready assign { selected = id }
      | Result.Err(PaymentDeclined(reason)) => Ready assign { selected = reason }
      | Result.Err(Timeout()) => Ready assign { selected = "expired" }
    }
  }
  state Ready { on NEXT -> Choose assign { selected = "" } }
  choice Choose {
    match pay {
      | Result.Ok(id) => End assign { selected = id }
      | Result.Err(PaymentDeclined(reason)) => End assign { selected = reason }
      | Result.Err(Timeout()) => End assign { selected = "expired" }
    }
  }
  final End
}`
}

const paid = { _adt: "Result", _tag: "Ok", value: "paid" }
const declined = {
  _adt: "Result",
  _tag: "Err",
  error: { _tag: "PaymentDeclined", reason: "limit" },
}
const expired = { _adt: "Result", _tag: "Err", error: { _tag: "Timeout" } }
const cases = [
  [paid, { id: "paid" }, "paid"],
  [declined, { reason: "limit" }, "limit"],
  [expired, {}, "expired"],
] as const

test.each([`-> ${reply}`, sugar, `strategy first ${sugar}`])(
  "live and v6 agree on first traces and evaluation failures for %s",
  async (signature) => {
    const source = payment(signature)
    const live = await loadLiveRules(source)
    assert(live.ok, JSON.stringify(live.diagnostics))
    expect(live.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "warning",
        message: expect.stringMatching(/partial.*no wildcard/),
      }),
    )
    const aot = await compileFixture<Record<string, (input: LiveEvalInput) => unknown>>(
      source,
      "rules",
    )
    const input = { context: { reply: expired, selected: "" }, event: { type: "CHECK" } }
    for (const [armIndex, [value, bindings]] of cases.entries()) {
      const args = { ...input, context: { ...input.context, reply: value } }
      const expected = {
        ruleset: "pay",
        strategy: "first",
        facts: {},
        value,
        matchedArms: [
          { armIndex, ruleId: `pay#${armIndex}`, wildcard: false, bindings, result: value },
        ],
      }
      const trace = live.bundle.evaluateRuleset("pay", args)
      expect(trace).toMatchObject(expected)
      expect(trace.matchedArms[0]?.bindings).toEqual(bindings)
      expect(aot.evalRule_payWithTrace!(args)).toEqual(expected)
      expect(() => live.bundle.evaluateRuleset("pay", args, trace.steps - 1)).toThrow(
        RuleStepLimitError,
      )
    }

    for (const run of [
      (name: string, args: LiveEvalInput) => live.bundle.evaluateRuleset(name, args),
      (name: string, args: LiveEvalInput) => aot[`evalRule_${name}WithTrace`]!(args),
    ]) {
      expect(() => run("partial", input)).toThrow("Non-exhaustive ruleset: partial")
      expect(() => run("required", input)).toThrow(
        new TypeError("Missing required value: required#0 event.reason"),
      )
      expect(() => run("partial", { ...input, event: { type: "SEND" } })).toThrow(
        expect.objectContaining({ name: "RuleInputError", path: "event.reason" }),
      )
      const value = [expired, paid, expired]
      expect(run("history", input)).toMatchObject({
        strategy: "collect",
        value,
        matchedArms: value.map((result, armIndex) => ({ result, armIndex })),
      })
    }
  },
)

test.each([`-> ${reply}`, sugar])(
  "v6 evaluates %s once per match and choice",
  async (signature) => {
    const { implementPay, rulesPay } = await compileFixture<{
      implementPay(this: void, impl: object): AnyStateMachine
      rulesPay: { evalRule_payWithTrace(input: LiveEvalInput): unknown }
    }>(payment(signature))
    const calls = vi.spyOn(rulesPay, "evalRule_payWithTrace")
    for (const [reply, , selected] of cases) {
      calls.mockClear()
      const actor = createActor(implementPay({})).start()
      try {
        actor.send({ type: "SET", reply })
        expect(calls).toHaveBeenCalledTimes(0)
        actor.send({ type: "CHECK" })
        expect(calls).toHaveBeenCalledTimes(1)
        expect(actor.getSnapshot()).toMatchObject({ value: "Ready", context: { selected } })
        actor.send({ type: "NEXT" })
        expect(calls).toHaveBeenCalledTimes(2)
        expect(actor.getSnapshot()).toMatchObject({ value: "End", context: { selected } })
      } finally {
        actor.stop()
      }
    }
  },
)
