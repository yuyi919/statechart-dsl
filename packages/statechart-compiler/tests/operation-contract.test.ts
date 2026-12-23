import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { Diagnostic } from "vscode-languageserver"
import { createStatechartServices, type Model } from "../src/index.js"
import { compileMachineIR, compileModuleIR } from "../src/ir/lower.js"
import { operationContract } from "../src/ir/model.js"
import { emitSource } from "../src/v6/emit.js"

const declarations = `services { PaymentGateway Audit }
data Declined { Invalid }`
const checkout = `machine Checkout {
 actors {
   charge(id: string): Promise<string> fails Declined requires PaymentGateway, Audit
   lookup: boolean
 }
 actions { record requires Audit }
 delays { retry }
 initial Idle
 state Idle {
   after 1s -> Idle
   after retry / record
   timeout retry -> Idle
 }
}`

async function inspect(source: string, shared?: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  if (shared) await parse(shared, { documentUri: "file:///m/shared.sc", validation: true })
  const doc = await parse(source, { documentUri: "file:///m/main.sc", validation: true })
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  return {
    model: doc.parseResult.value,
    errors: doc.diagnostics
      ?.filter((d) => d.severity === 1)
      .map((d) => Diagnostic.getMessageString(d)),
  }
}

test("logical contracts and named timers retain their origins across files", async () => {
  const { model, errors } = await inspect(checkout, declarations)
  expect(errors).toEqual([])
  const ir = compileModuleIR(model)
  expect(ir).toStrictEqual(JSON.parse(JSON.stringify(ir)))
  expect(ir.services).toMatchObject([
    { name: "PaymentGateway", source: { uri: "file:///m/shared.sc" } },
    { name: "Audit" },
  ])
  expect(compileMachineIR(model.machines[0]!).services).toEqual(ir.services)
  const [charge, lookup, record, retry] = ir.machines[0]!.slots
  if (charge?.kind !== "actor" || lookup?.kind !== "actor") throw new Error("Expected actors")
  expect(operationContract(charge)).toMatchObject({
    input: [{ name: "id", type: { name: "string" } }],
    success: { name: "string" },
    failure: { name: "Declined" },
    requirements: ["PaymentGateway", "Audit"],
  })
  expect(operationContract(lookup)).toMatchObject({
    input: [],
    success: { name: "boolean" },
    failure: { name: "never" },
    requirements: [],
  })
  expect(record).toMatchObject({ kind: "action", requirements: ["Audit"] })
  expect(retry).toMatchObject({ kind: "delay", name: "retry", params: [] })
  expect(ir.machines[0]!.states[0]!.transitions).toMatchObject([
    { kind: "after", delayMs: 1000 },
    { kind: "after", delay: "retry" },
    { kind: "timeout", delay: "retry" },
  ])
})

test("existing identifiers remain available", async () => {
  const { model, errors } = await inspect(`type services = number machine delays {
 actors { load: services failure: boolean requires: string }
 actions { log requires }
 initial failure state failure { entry requires }
 }`)
  expect(errors).toEqual([])
  expect(compileModuleIR(model)).not.toHaveProperty("services")
})

test("strategy words can name consecutive actions, events and states", async () => {
  const { model, errors } = await inspect(`services { Audit }
  machine M {
    events { first }
    actions { log first collect sum max count strategy requires Audit }
    initial sum
    state sum { on first -> max / log, first, collect, sum, max, count, strategy }
    final max
  }`)
  expect(errors).toEqual([])
  const { slots } = compileModuleIR(model).machines[0]!
  expect(slots.map((slot) => slot.name)).toEqual([
    "log",
    "first",
    "collect",
    "sum",
    "max",
    "count",
    "strategy",
  ])
  expect(slots.at(-1)).toMatchObject({ requirements: ["Audit"] })
})

test.each([
  ["services { Audit }", /Duplicate module symbol 'Audit'/],
  ["type Audit = string", /Duplicate module symbol 'Audit'/],
  ["machine PaymentGateway {}", /Duplicate module symbol 'PaymentGateway'/],
  ["machine M { actors { run: string requires Missing } }", /Unknown service 'Missing'/],
  ["machine M { actors { run: string requires Declined } }", /Unknown service 'Declined'/],
  ["machine M { actions { log requires Unknown } }", /Unknown service 'Unknown'/],
  ["machine M { actors { run: string requires Audit, Audit } }", /Duplicate.*'Audit'/],
  ["machine M { actions { log requires Audit, Audit } }", /Duplicate.*'Audit'/],
  ["machine M { actors { run: string fails Audit } }", /Unknown type 'Audit'/],
  ["machine M { actors { run: string fails Bad } }", /Unknown type 'Bad'/],
  ["machine M { guards { ready requires Audit } }", /Guard.*requires/],
  ["machine M { delays { retry requires Audit } }", /Delay.*requires/],
  ["machine M { actions { log fails Declined } }", /Action.*fails/],
  ["machine M { guards { ready fails Declined } }", /Guard.*fails/],
  ["machine M { delays { wait fails Declined } }", /Delay.*fails/],
  ["machine M { delays { retry } delays { retry } }", /Duplicate delay 'retry'/],
  ["machine M { actors { run: number run: string requires Audit } }", /Duplicate actor 'run'/],
  ["machine M { actions { log log requires Audit } }", /Duplicate action 'log'/],
  [
    "machine M { initial A state A { after retry -> A } } machine N { delays { retry } }",
    /Unknown delay 'retry'/,
  ],
  ["machine M { initial A state A { timeout retry -> A } }", /Unknown delay 'retry'/],
] as const)("rejects invalid operations in %s", async (source, issue) => {
  const { errors } = await inspect(source, declarations)
  expect(errors?.join()).toMatch(issue)
})

test("service references reject ambiguous siblings", async () => {
  const { errors } = await inspect(
    "machine M { actions { record requires Audit } }",
    "services { Audit Audit }",
  )
  expect(errors?.join()).toMatch(/Ambiguous service 'Audit'/)
})

test("a rejected promise cannot be treated as the declared business failure", async () => {
  const { errors } = await inspect(
    `machine M {
  actors { run: Promise<string> fails Declined }
  emitted { Failed(reason: Declined) }
  initial A
  state A { invoke run { onError / emit Failed(event.error) } }
 }`,
    declarations,
  )
  expect(errors?.join()).toMatch(/not assignable/)
})

test("clauses belong to one slot, including an action named failure", async () => {
  const { model, errors } = await inspect(
    `machine M {
  actions { prepare(id: string) requires PaymentGateway, Audit failure requires Audit commit }
  actors { send: string requires Audit retry: number fails Declined }
 }`,
    declarations,
  )
  expect(errors).toEqual([])
  const slots = compileModuleIR(model).machines[0]!.slots
  expect(slots).toMatchObject([
    { name: "prepare", requirements: ["PaymentGateway", "Audit"] },
    { name: "failure", requirements: ["Audit"] },
    { name: "commit" },
    { name: "send", requirements: ["Audit"] },
    { name: "retry", failure: { name: "Declined" } },
  ])
  expect(slots[2]).not.toHaveProperty("requirements")
  expect(slots[4]).not.toHaveProperty("requirements")
})

test.each([
  "actors { run: Promise<string> failure /* reason */ Declined requires Audit }",
  "actors { run: boolean failure (string | number) }",
  "ruleset check -> string failure Declined { _ => Result.Ok('paid') }",
])("points old clauses to fails in %s", async (declaration) => {
  const { errors } = await inspect(`machine M { ${declaration} }`, declarations)
  expect(errors).toContainEqual(expect.stringMatching(/failure.*fails/))
})

test("fails and failure are contextual, including adjacent declarations", async () => {
  const { model, errors } = await inspect(
    `machine M {
    // actors { unused: string failure Bad }
    context { failure: string = "failure Bad" fails: string = "fails Bad" }
    actors {
      load: string
      failure(fails: number): string
      fails(failure: string): boolean fails unknown requires Audit
      save: string fails (string | number)
    }
    actions { prepare failure fails commit }
    guards { ready fails available }
    delays { retry fails wait }
    ruleset fails -> string { _ => ctx.failure }
    ruleset failure -> string fails string { _ => Result.Err(ctx.fails) }
  }`,
    declarations,
  )
  expect(errors).toEqual([])
  const ir = compileModuleIR(model).machines[0]!
  expect(ir.slots[2]).toMatchObject({
    name: "fails",
    failure: { name: "unknown" },
    requirements: ["Audit"],
  })
  expect(ir.rulesets[0]?.returnType).toMatchObject({ kind: "named", name: "string" })
})

test.each(["actions", "guards", "delays"])(
  "%s keeps fails as a name when ambiguous declarations are split into blocks",
  async (section) => {
    for (const [name, shared] of [
      ["Declined", declarations],
      ["count", "error count"],
    ] as const) {
      const adjacent = `machine M { ${section} { log fails /* gap */\n${name} } }`
      expect((await inspect(adjacent)).errors).toEqual([])
      expect((await inspect(adjacent, shared)).errors).toEqual([
        expect.stringContaining("cannot specify 'fails'"),
      ])
      const split = `machine M { ${section} { log } ${section} { fails } ${section} { ${name} } }`
      const { model, errors } = await inspect(split, shared)
      expect(errors).toEqual([])
      expect(compileModuleIR(model).machines[0]!.slots.map((slot) => slot.name)).toEqual([
        "log",
        "fails",
        name,
      ])
    }
  },
)

test("actors omit business failures and services by default", async () => {
  const { model, errors } = await inspect("machine M { actors { load: Promise<string> } }")
  expect(errors).toEqual([])
  const [actor] = compileModuleIR(model).machines[0]!.slots
  if (actor?.kind !== "actor") throw new Error("Expected actor")
  expect(operationContract(actor)).toMatchObject({
    success: { name: "string" },
    failure: { name: "never" },
    requirements: [],
  })
})

test.each(["unknown", "never"])("rejects a private type named %s before emission", async (name) => {
  const { errors } = await inspect(`machine M {
    type ${name} = string
    actors { load: number fails unknown }
    initial A
    state A { invoke load { onError -> A } }
  }`)
  expect(errors).toEqual([expect.stringContaining(`built-in type '${name}'`)])
})

test("a renamed private type preserves explicit unknown and the implicit never", async () => {
  const { model, errors } = await inspect(`machine M {
    type LocalText = string
    actors { load: string lookup(value: LocalText): number fails unknown }
    initial A
    state A { invoke load { onError -> Failed } }
    final Failed
  }`)
  expect(errors).toEqual([])
  const ir = compileModuleIR(model)
  const effect = emitSource(ir, { core: "xstate", services: new Map() })
  expect(effect).toContain("$Effect.Effect<string, never, $actor$load>")
  expect(effect).toContain("$Effect.Effect<number, unknown, $actor$lookup>")
  expect(effect).toContain("error: $Failure<never>")
  expect(emitSource(ir)).toContain("error: unknown")
})

test.each([
  "actions { log fails Declined(id: string) }",
  "actions { log fails Declined requires Audit }",
  "guards { ready fails Declined(id: string) }",
])("fails is a name before a distinct slot in %s", async (section) => {
  const { errors } = await inspect(`machine M { ${section} }`, declarations)
  expect(errors).toEqual([])
})
