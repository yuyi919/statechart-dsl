import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import type { AnyStateMachine } from "xstate"
import { simulate } from "../evals/simulate.js"
import { createStatechartServices, type Model } from "../src/index.js"
import { compileMachineIR } from "../src/ir/lower.js"
import { compileFixture } from "./compile-fixture.js"

const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)

test("always is a name, not an eventless edge, and after 0ms waits for the clock", async () => {
  const source = `machine Clock {
    actions { trace(name: string) }
    initial always
    state always { after 0ms -> done / trace(event.type) }
    final done
  }`
  const invalid = await parse(source.replace("after 0ms", "always"))
  expect(invalid.parseResult.parserErrors.length).toBeGreaterThan(0)
  const { implementClock } = await compileFixture<{
    implementClock: (impl: { actions: { trace(name: string): void } }) => AnyStateMachine
  }>(source)
  const result = simulate(
    (trace) => implementClock({ actions: { trace } }),
    { state: "always", calls: [] },
    [{ advanceMs: 0, expected: { state: "done", calls: ["xstate.after.0.Clock.always"] } }],
  )
  expect(result.divergence).toBeUndefined()
})

test("control flow preserves timed edges, absent targets and canonical history paths", async () => {
  const doc = await parse(`machine Clock {
    events { RESET TICK }
    guards { ready }
    actions { log }
    initial Active
    state Active {
      initial First
      tags "busy", "visible"
      history deep last -> First
      state First {
        on TICK [guard ready] / log
        on RESET -> First reenter
        after 5s / log
        timeout 15m [guard ready] -> End
      }
    }
    final End
  }`)
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  const machine = compileMachineIR(doc.parseResult.value.machines[0]!).machines[0]!
  expect(machine).toStrictEqual(JSON.parse(JSON.stringify(machine)))
  const active = machine.states[0]!
  expect(active.tags).toEqual(["busy", "visible"])
  expect(active.children[0]).toMatchObject({
    kind: "history",
    history: { mode: "deep", target: "Active.First" },
  })
  const edges = active.children[1]!.transitions
  expect(edges).toMatchObject([
    { kind: "event", event: "TICK", guard: { name: "ready" }, actions: [{ name: "log" }] },
    { kind: "event", event: "RESET", target: "Active.First", reenter: true },
    { kind: "after", delayMs: 5000 },
    { kind: "timeout", delayMs: 900000, guard: { name: "ready" }, target: "End" },
  ])
  expect(edges[0]).not.toHaveProperty("target")
  expect(edges[2]).not.toHaveProperty("target")
})
