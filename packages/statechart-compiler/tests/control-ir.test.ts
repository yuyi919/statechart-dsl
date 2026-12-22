import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { compileMachineToXState, createStatechartServices, type Model } from "../src/index.js"
import { compileMachineIR } from "../src/ir/lower.js"

const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)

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
        on TICK [ready] / log
        on RESET -> First reenter
        after 5s / log
        timeout 15m [ready] -> End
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

test.each([
  'tags "busy"',
  "timeout 1m -> B",
  "on T / log",
  "on T -> A reenter",
  "initial X state X history shallow h -> X",
])("v5 rejects %s before rendering an incomplete chart", async (body) => {
  const doc = await parse(
    `machine Clock { events { T } actions { log } initial A state A { ${body} } final B }`,
  )
  expect(doc.parseResult.parserErrors).toEqual([])
  const model = doc.parseResult.value
  expect(() => compileMachineToXState(model.machines[0]!, model, "v5")).toThrow(/--target v6/)
})
