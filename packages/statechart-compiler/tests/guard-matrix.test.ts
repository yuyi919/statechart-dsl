import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadLiveRules } from "../src/browser.js"
import { compileDualFixture } from "./dual-fixture.js"

const events = ["SPEAK", "PASS", "TIMEOUT"]
const forms = ["Expanded", "Mixed", "Shared", "Combined"]

function model(name: string) {
  const guards =
    name === "Mixed" || name === "Combined"
      ? ["ruleset stale(event) or not guard alive(event.by)"]
      : ["ruleset stale(event)", "not guard alive(event.by)"]
  const triggers = name === "Shared" || name === "Combined" ? [events.join(" | ")] : events
  const reject = triggers.flatMap((event) =>
    guards.map((guard) => `on ${event} [${guard}] / emit Rejected`),
  )
  const accept = events.map((event) => `on ${event} / emit Recorded(event.type, event.by)`)
  return `machine ${name} {
    context { day: number = 1 }
    events { SPEAK(day: number, by: number, text: string) PASS(day: number, by: number) TIMEOUT(day: number, by: number) }
    emitted { Recorded(kind: string, by: number) Rejected }
    guards { alive(by: number) }
    ruleset stale(event: SPEAK | PASS | TIMEOUT) -> boolean { event.day != ctx.day => true | _ => false }
    initial Talking
    state Talking {
      ${reject.join("\n")}
      ${accept.join("\n")}
    }
  }`
}

const routing = `
machine Routing {
  events { A(n:number) B(n:number) SEND(n:number) }
  internalEvents { C(n:number) }
  emitted { Chosen(kind:string,n:number) Arrived(n:number) Fallback(kind:string) Special }
  facts(event: A | B | C) { copy = event.n }
  ruleset seven(event: A | B | C) -> boolean { facts.copy == 7 => true | _ => false }
  ruleset positive(event: A | B | C) -> boolean { facts.copy > 0 => true | _ => false }
  initial Play
  state Play {
    initial Open
    on A | B | C / emit Fallback(event.type)
    state Open {
      on SEND / raise C(event.n)
      on B [ruleset seven(event)] / emit Special
      on A | B | C -> match positive(event) {
        true => Check / emit Chosen(event.type, facts.copy)
        | false => Closed
      }
    }
    choice Check {
      match positive(event) { true => Arrive(facts.copy) | false => Closed }
    }
    state Arrive(n:number) { entry emit Arrived(input.n) on SEND -> Open }
    state Closed { on SEND -> Open }
  }
}`

test("mic gate preserves rule evidence, receipts and lazy host calls for each spelling", async ({
  onTestFinished,
}) => {
  for (const name of forms) {
    const result = await loadLiveRules(model(name))
    if (!result.ok) throw Error(JSON.stringify(result.errors))
    for (const type of events)
      for (const day of [1, 2]) {
        const trace = result.bundle.evaluateRuleset("stale", {
          context: { day: 1 },
          event: { type, day, by: 1, text: "hello" },
        })
        expect(trace.value).toBe(day !== 1)
        expect(trace.matchedArms.map((a) => a.ruleId)).toEqual([day !== 1 ? "stale#0" : "stale#1"])
      }
  }
  const dest = await compileDualFixture(forms.map(model).join("\n") + routing, onTestFinished)
  const runner = readFileSync(join(import.meta.dirname, "guard-matrix.mjs.txt"), "utf8")
  execFileSync(
    process.execPath,
    ["--disallow-code-generation-from-strings", "--input-type=module", "-", ...forms],
    {
      cwd: dest,
      input: runner,
      timeout: 15000,
      stdio: ["pipe", "inherit", "inherit"],
    },
  )
}, 40000)
