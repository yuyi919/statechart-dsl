import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { Diagnostic } from "vscode-languageserver"
import { createStatechartServices, type Model } from "../src/index.js"
import { compileMachineIR } from "../src/ir/lower.js"

async function inspect(source: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source, { validation: true })
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  const errors = doc.diagnostics
    ?.filter((d) => d.severity === 1)
    .map((d) => Diagnostic.getMessageString(d))
  return { errors, machine: doc.parseResult.value.machines[0]! }
}

const sample = `machine Clock {
  events { GO(n: number) }
  internalEvents { TICK(count: number) }
  emitted { Paid(id: string, count: number) }
  actions { raise emit(n: number) }
  initial A
  state A {
    entry raise TICK(0)
    exit emit Paid("done", 2)
    on GO / raise, raise TICK(event.n), emit(1)
    on TICK / emit Paid("tick", event.count)
  }
}`

test("event protocols keep their declarations, order and action kinds in IR", async () => {
  const { errors, machine } = await inspect(sample)
  expect(errors).toEqual([])
  const ir = compileMachineIR(machine).machines[0]!
  expect(ir).toStrictEqual(JSON.parse(JSON.stringify(ir)))
  expect(ir).toMatchObject({
    events: [{ name: "GO" }],
    internalEvents: [{ name: "TICK", params: [{ name: "count" }] }],
    emitted: [{ name: "Paid", params: [{ name: "id" }, { name: "count" }] }],
    states: [
      {
        entry: [{ kind: "raise", name: "TICK" }],
        exit: [{ kind: "emit", name: "Paid" }],
        transitions: [
          {
            actions: [
              { name: "raise" },
              { kind: "raise", name: "TICK", args: [{ path: "event.n" }] },
              { name: "emit" },
            ],
          },
          {
            event: "TICK",
            actions: [
              { kind: "emit", name: "Paid", args: [{ value: "tick" }, { path: "event.count" }] },
            ],
          },
        ],
      },
    ],
  })
  expect(ir.states[0]!.transitions[0]).not.toHaveProperty("actions.0.kind")
})

test("protocol keywords remain identifiers in existing machines", async () => {
  const { errors, machine } = await inspect(`type emitted = number
  machine internalEvents {
    events { emit }
    actions { raise(n: emitted) emit }
    initial raise
    state raise { on emit -> emitted / raise(1), emit }
    final emitted
  }`)
  expect(errors).toEqual([])
  const ir = compileMachineIR(machine).machines[0]!
  expect(ir).not.toHaveProperty("internalEvents")
  expect(ir).not.toHaveProperty("emitted")
})

test.each([
  ["on TICK", "on Paid"],
  ["raise TICK(0)", "raise GO(0)"],
  ["raise TICK(0)", 'raise Paid("x",0)'],
  ["raise TICK(0)", "emit TICK(0)"],
  ["raise TICK(0)", "emit GO(0)"],
  ["raise TICK(0)", "TICK(0)"],
])("restricts the scope when replacing %s with %s", async (before, after) => {
  const { errors } = await inspect(sample.replace(before, after))
  expect(errors?.join()).toMatch(/Could not resolve/)
})
