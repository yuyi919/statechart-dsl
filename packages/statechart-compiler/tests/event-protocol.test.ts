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

const scoped = `
data Decision { Approved(amount: number) }
machine Checkout {
  context { id: string = "ok" }
  events { GO(n: number) }
  internalEvents { TICK(count: number) }
  emitted { Paid(id: string, count: number) Seen(count: number | undefined) Failed(reason: unknown) }
  actors { pay: Promise<number> }
  ruleset decide(event: GO | TICK) -> Decision { _ => Decision.Approved(event.n) }
  initial A(1)
  state A(start: number) {
    entry raise TICK(input.start), emit Seen(event.count)
    exit emit Paid(ctx.id, input.start)
    after 5s / raise TICK(0)
    on GO -> match decide(event) {
      Decision.Approved(amount) => A / emit Paid(ctx.id, amount), raise TICK(event.n)
    }
    on TICK / emit Paid(ctx.id, event.count)
    invoke pay {
      onDone / emit Paid(ctx.id, event.output)
      onError / emit Failed(event.error)
    }
  }
}`

test("protocol calls use local input, match bindings, optional hook fields and awaited outputs", async () => {
  expect((await inspect(scoped)).errors).toEqual([])
})

test.each([
  ["TICK(count: number)", "GO(count: number)", /Duplicate event 'GO'/],
  ["Paid(id: string", "TICK(id: string", /Duplicate event 'TICK'/],
  ["Seen(count: number", "Paid(count: number", /Duplicate event 'Paid'/],
  ["Paid(id: string, count: number)", "Paid(id: string, id: number)", /Duplicate.*'id'/],
  ["raise TICK(input.start)", "raise TICK", /TICK.*expects 1/],
  ["emit Seen(event.count)", "emit Seen(1,2)", /Seen.*expects 1/],
  ["raise TICK(input.start)", "raise TICK(event.n)", /not assignable/],
  ["emit Paid(ctx.id, input.start)", "emit Paid(ctx.id, ctx.id)", /not assignable/],
  ["raise TICK(0)", "raise TICK(event.n)", /Unknown field 'event.n'/],
  ["raise TICK(event.n)", "raise TICK(event.count)", /Unknown field 'event.count'/],
  ["emit Paid(ctx.id, amount)", "emit Paid(amount, event.n)", /not assignable/],
  ["emit Paid(ctx.id, event.count)", "emit Paid(ctx.id, event.n)", /Unknown field 'event.n'/],
  ["emit Paid(ctx.id, event.count)", "emit Paid(ctx.id, amount)", /unavailable value 'amount'/],
  ["emit Paid(ctx.id, event.output)", "emit Paid(event.output, 1)", /not assignable/],
  ["emit Failed(event.error)", "raise TICK(event.error)", /not assignable/],
  ["emit Failed(event.error)", "raise TICK(event.output)", /Unknown field 'event.output'/],
] as const)("checks %s replaced by %s", async (before, after, diagnostic) => {
  expect((await inspect(scoped.replace(before, after))).errors?.join()).toMatch(diagnostic)
})

test("choice branches stay pure", async () => {
  const { errors } = await inspect(
    `machine M { internalEvents { T } context { n: number = 0 } initial A choice A { match ctx.n { _ => B / raise T } } final B }`,
  )
  expect(errors?.join()).toMatch(/Choice branches cannot run actions/)
})

test.each(["events", "internalEvents", "emitted"])(
  "%s cannot overwrite the event discriminator",
  async (section) => {
    const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
    const doc = await parse(`machine M { ${section} { BAD(type: string) } }`, { validation: true })
    expect(doc.diagnostics?.some((d) => d.severity === 1)).toBe(true)
  },
)

test.each([
  "timeout 1s -> B",
  'tags "x"',
  "choice C { match ctx.n { _ => B } }",
  "history shallow last -> C state C",
])("legacy zero-argument action before %s", async (body) => {
  const { errors } = await inspect(
    `machine M { context {n:number=1} actions { raise } initial A state A { entry raise ${body} } final B }`,
  )
  expect(errors).toEqual([])
})

test("resolution is local to one machine and one kind of call", async () => {
  const { errors } = await inspect(`
 machine A {
  internalEvents { S }
  emitted { E }
  actions { S E }
  initial X
  state X { entry S, raise S, E, emit E }
 }
 machine B {
  emitted { S }
  initial X
  state X { entry raise S }
 }`)
  expect(errors).toHaveLength(1)
  expect(errors?.[0]).toMatch(/Could not resolve.*'S'/)
})
