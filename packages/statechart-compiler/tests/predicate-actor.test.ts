import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { evalStatechartSource, outlineStatechartSource } from "../src/browser.js"
import { compileDualFixture } from "./dual-fixture.js"

const gate = `
machine Gate {
  type Packet = { a: boolean, b: boolean, c: boolean, enabled: boolean }
  context { stored: boolean = false }
  events { GO(packet: Packet) }
  internalEvents { DONE }
  guards { guard(ok: boolean) }
  actions { record(ok: boolean) }
  predicate both(a: boolean, b: boolean) { a and b }
  predicate enabled(flag: boolean) { both(flag, true) }
  facts(event: GO | DONE) { ready = event.type == "GO" and enabled(event.packet.enabled) }
  ruleset permitted(event: GO | DONE) -> boolean {
    enabled(facts.ready) => both(facts.ready, true)
    _ => false
  }
  initial Start
  state Start {
    on GO [both(event.packet.a, event.packet.b) and guard guard(true)
      and enabled(event.packet.c) and enabled(event.packet.c) and ruleset permitted(event)]
      -> Allowed(enabled(true)) assign { stored = enabled(true) } / record(enabled(true))
    on GO -> Refused
  }
  state Allowed(ok: boolean) { entry record(enabled(input.ok)), raise DONE on DONE -> Success }
  final Success
  final Refused
}`

const calc = `machine Calc {
  events { RUN(divisor: number, n: number) }
  predicate positive(x: number | null) { x is number and x > 0 }
  predicate passes(n: number, d: number) { positive(n / d) }
  predicate check(o: Option<number>) { o is Option.Some(n) where positive(n) }
  ruleset ok(event: RUN) -> boolean {
    check(Option.Some(event.n)) => passes(event.n, event.divisor)
    _ => false
  }
  initial S state S {}
}`

const standalone = `machine Standalone {
  output: boolean
  events { GO(n: number) }
  context { value: number = 0 }
  predicate positive(n: number) { n > 0 }
  initial Start
  state Start { on GO [positive(event.n)] -> Decide assign { value = event.n } }
  choice Decide { match ctx.value { number where positive(ctx.value) => Accepted | _ => Refused } }
  final Accepted output positive(ctx.value)
  final Refused output false
}`

test("predicates are visible without becoming host slots, rules or new evidence", async () => {
  const [machine] = (await outlineStatechartSource(gate)).machines
  expect(machine!.predicates).toEqual([
    {
      name: "both",
      input: [
        { name: "a", type: "boolean" },
        { name: "b", type: "boolean" },
      ],
    },
    { name: "enabled", input: [{ name: "flag", type: "boolean" }] },
  ])
  expect(machine!.contracts!.slots.map((s) => s.name)).toEqual(["guard", "record"])
  for (const enabled of [true, false]) {
    const result = await evalStatechartSource(gate, {
      context: { stored: false },
      event: { type: "GO", packet: { a: true, b: true, c: true, enabled } },
    })
    expect(result.ok).toBe(true)
    expect(Object.keys(result.results)).toEqual(["permitted"])
    expect(result.results.permitted).toMatchObject({
      value: enabled,
      facts: { ready: enabled },
      matchedArms: [{ ruleId: enabled ? "permitted#0" : "permitted#1" }],
    })
  }
})

test("Pure, Effect and the interpreter preserve call-by-value order, evidence and numeric locations", async ({
  onTestFinished,
}) => {
  const input = (n: number, divisor: number) => ({
    context: {},
    event: { type: "RUN", n, divisor },
  })
  const error = await evalStatechartSource(calc, input(1, 0))
  expect(error.error).toMatch(/Division by zero at line 4, offset \d+ \(ok#0\)/)
  const results = await Promise.all(
    [input(1, 2), input(0, 0)].map(async (x) => (await evalStatechartSource(calc, x)).results.ok),
  )
  expect(results.map((r) => r?.value)).toEqual([true, false])
  const consumer = readFileSync(join(import.meta.dirname, "predicate-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture(
    [calc, gate, standalone].join("\n"),
    onTestFinished,
    consumer,
  )
  execFileSync(
    process.execPath,
    [
      "consumer.mjs",
      JSON.stringify(
        results.map((r) => ({
          ruleset: r!.ruleset,
          strategy: r!.strategy,
          facts: r!.facts,
          value: r!.value,
          matchedArms: r!.matchedArms.map(({ armIndex, ruleId, wildcard, result, bindings }) => ({
            armIndex,
            ruleId,
            wildcard,
            result,
            bindings,
          })),
        })),
      ),
      error.error!,
    ],
    { cwd: dest, stdio: "inherit", timeout: 15000 },
  )
}, 40000)
