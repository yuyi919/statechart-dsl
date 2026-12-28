import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

async function errors(source: string) {
  const { diagnostics } = await validateStatechartSource(source)
  return diagnostics.filter((d) => d.severity === "error").map((d) => d.message)
}

const sample = `machine Checkout {
  input { id: string }
  context { input: string = input.id receipt: string | null = null }
  events { FAIL(reason: string) RESET RETRY }
  actors { log(reason: string): Promise<string> }
  actions { audit(reason: string) }
  guards { valid(reason: string) }
  initial idle
  state idle {
    on FAIL -> Failed(event.reason) assign { receipt = ctx.input }
  }
  state Failed(reason: string) where { receipt: string } {
    initial child
    entry audit(input.reason)
    exit audit(input.reason)
    invoke log(input.reason) {
      onDone [guard valid(input.reason)] -> Failed assign { receipt = event.output }
      onError -> idle / audit(input.reason)
    }
    on RETRY -> Failed assign { receipt = input.reason }
    after 1s -> Next(ctx.receipt)
    state child { on RESET -> Failed }
  }
  state Next(code: string) where { receipt: string }
}`

test("direct state input, retained targets and source refinements", async () => {
  expect(await errors(sample)).toEqual([])
})

test.each([
  ["Failed(event.reason)", "Failed", /Failed.*expects 1/],
  ["Failed(event.reason)", "Failed(2)", /not assignable/],
  ["Failed(event.reason)", "Failed(input.id)", /input/],
  ["Failed(event.reason)", "Failed.child", /ancestor.*Failed/i],
  ["RETRY -> Failed", 'RETRY -> Failed("bad")', /already active.*Failed/i],
  ["RESET -> Failed", 'RESET -> Failed("bad")', /already active.*Failed/i],
  ["RESET -> Failed", "RESET -> Failed / audit(input.reason)", /input/],
  ["entry audit(input.reason)", "entry audit(input.id)", /input.id/],
  ["Failed(reason: string)", "Failed(reason: string, reason: string)", /duplicate.*reason/i],
  ["receipt = ctx.input", "receipt = null", /where.*receipt/i],
  [" assign { receipt = ctx.input }", "", /where.*receipt/i],
  ["receipt = input.reason", "receipt = null", /where.*receipt/i],
  ["where { receipt: string }", "where { receipt: number }", /where.*receipt.*narrow/i],
  ["where { receipt: string }", "where { missing: string }", /unknown.*missing/i],
  ["where { receipt: string }", "where { receipt: string receipt: string }", /duplicate.*receipt/i],
] as const)("diagnoses %s changed to %s", async (from, to, message) => {
  expect(await errors(sample.replace(from, to))).toContainEqual(expect.stringMatching(message))
})

const nested = `machine M {
  context { x: string | null = "ok" }
  initial Outer("first")
  state Outer(p: string) {
    initial Inner(1)
    state Inner(n: number) where { x: string }
  }
}`

test("checks explicit and implicit initial paths and static arguments", async () => {
  expect(await errors(nested)).toEqual([])
  for (const [from, to, message] of [
    ['= "ok"', "= null", /where.*x/i],
    ['Outer("first")', "Outer(ctx.x)", /static/i],
    ["Inner(1)", "Inner(input.p)", /static/i],
    ["initial Inner(1)", "", /Inner.*expects 1/],
    ["Inner(1)", 'Inner("bad")', /not assignable/],
  ] as const)
    expect(await errors(nested.replace(from, to))).toContainEqual(expect.stringMatching(message))
})

test("checks both explicit descendant and default entry, without assuming the original context", async () => {
  const source = nested.replace(
    'initial Outer("first")',
    'initial idle state idle { after 1s -> Outer("next") }',
  )
  expect(await errors(source)).toContainEqual(expect.stringMatching(/where.*x/i))
  expect(
    await errors(source.replace('Outer("next")', 'Outer("next") assign { x = "ok" }')),
  ).toEqual([])
})

test("pattern variables named input shadow the local parameter record", async () => {
  const source = `data Decision { Save(id: number) }
  machine M {
    events { GO }
    actions { audit(n: number) }
    ruleset pick -> Decision { _ => Decision.Save(1) }
    initial Ready(2)
    state Ready(count: number) {
      on GO -> match pick {
        Decision.Save(input) => Next(input) / audit(input)
      }
    }
    state Next(n: number)
  }`
  expect(await errors(source)).toEqual([])
  expect(
    await errors(source.replace("Save(input)", "Save(id)").replaceAll("(input)", "(input.count)")),
  ).toEqual([])
})

test("a retained parent cannot invalidate a child's refinement", async () => {
  const source = nested.replace(
    "initial Inner(1)",
    "initial Inner(1) after 1s -> Outer assign { x = null }",
  )
  expect(await errors(source)).toEqual([expect.stringMatching(/Inner.*where.*x/)])
  const child = nested.replace(
    "where { x: string }",
    "where { x: string } { after 1s -> Outer assign { x = null } }",
  )
  expect(await errors(child)).toEqual([expect.stringMatching(/Inner.*where.*x/)])
})

test("direct descendant entry must satisfy every activated ancestor", async () => {
  const source = `machine M {
    context { receipt: string | null = null }
    initial idle
    state idle { after 1s -> Outer.Inner("arg") }
    state Outer where { receipt: string } {
      initial Inner("initial")
      state Inner(p: string)
    }
  }`
  expect(await errors(source)).toEqual([expect.stringMatching(/Outer.*where.*receipt/)])
  expect(await errors(source.replace('("arg")', '("arg") assign { receipt = "ok" }'))).toEqual([])
})

test("parallel initial paths and writes to another region's narrowed field", async () => {
  const source = `machine M {
    context { x: string | null = "ok" }
    initial P
    parallel P {
      region left { initial A(1) state A(n: number) where { x: string } }
      region right { initial B state B { after 1s -> B assign { x = "still ok" } } }
    }
  }`
  expect(await errors(source)).toEqual([])
  expect(await errors(source.replace("A(1)", "A"))).toEqual([expect.stringMatching(/A.*expects 1/)])
  for (const literal of ['"ok"', '"still ok"']) {
    expect(await errors(source.replace(literal, "null"))).toEqual([
      expect.stringMatching(/A.*where.*x/),
    ])
  }
})

test("argument diagnostics use the source scope, including invoke results and nested constructors", async () => {
  const source = `newtype Id = string
  machine M {
    actors { read(id: Id): Promise<string> }
    initial A(Id("first"))
    state A(id: Id) {
      invoke read(input.id) { onDone -> B(event.output) }
    }
    state B(text: string)
  }`
  expect(await errors(source)).toEqual([])
  expect(await errors(source.replace('Id("first")', "Id(event.field)"))).toEqual([
    expect.stringMatching(/static/),
  ])
  expect(await errors(source.replace("event.output", "event.missing"))).toEqual([
    expect.stringMatching(/event.missing/),
  ])
  expect(await errors(source.replace("input.id", "input.id.value"))).toEqual([
    expect.stringMatching(/not assignable/),
  ])
})
