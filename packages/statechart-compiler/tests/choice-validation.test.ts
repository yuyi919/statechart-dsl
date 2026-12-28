import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

async function errors(source: string) {
  const { diagnostics } = await validateStatechartSource(source)
  return diagnostics.filter((d) => d.severity === "error").map((d) => d.message)
}

const sample = `data Outcome { Fail(reason: string) Ok }
machine M {
  context { ticket: string = "id" receipt: string | null = null amount: number = 0 }
  actions { audit(reason: string) }
  ruleset decide -> Outcome { _ => Outcome.Ok }
  initial Route
  choice Route { match decide {
    | Outcome.Fail(input) => Failed(input) assign { receipt = input }
    | Outcome.Ok => Settled assign { receipt = ctx.ticket }
  } }
  state Failed(reason: string) where { receipt: string } { after 1s -> Route }
  state Settled where { receipt: string } { after 1s -> Route }
}`

test("choice binds arguments and patches and makes each branch target reachable", async () => {
  expect((await validateStatechartSource(sample)).diagnostics).toEqual([])
})

test.each([
  ["match decide", "match decied", /ruleset.*decied/i],
  ["match decide", "match event.amount", /selector/i],
  ["match decide", "match ctx.amout", /ctx.amout/],
  ["Outcome.Ok =>", "Outcome.Fail(other) =>", /duplicate/i],
  ["Outcome.Ok =>", "Outcome.Wrong =>", /Outcome.Wrong/],
  ["Outcome.Ok =>", 'Outcome.Fail("x") =>', /non-exhaustive/i],
  ["Fail(input) => Failed(input)", 'Fail("x") => Failed("x")', /non-exhaustive/i],
  ["Failed(input)", "Failed", /Failed.*expects 1/],
  ["Failed(input)", "Failed(1)", /not assignable/],
  ["Failed(input)", "Failed(other)", /other/],
  ["Failed(input)", "Unknown", /Unknown/],
  ["receipt = input", "receipt = null", /where.*receipt/],
  ["receipt = ctx.ticket", "receipt = input", /input/],
  ["receipt = ctx.ticket", "receipt = ctx.receipt", /where.*receipt/],
  ["receipt = ctx.ticket }", 'receipt = ctx.ticket } / audit("bad")', /choice.*action/i],
] as const)("validates choice changing %s to %s", async (from, to, expected) => {
  expect(await errors(sample.replace(from, to))).toContainEqual(expect.stringMatching(expected))
})

test("closed selectors expand aliases, open and optional paths need a fallback", async () => {
  const source = `type Flag = boolean | null
  machine M {
    input { source: { flag: Flag } }
    context { dataField: { flag: Flag } = input.source }
    initial Route
    choice Route { match ctx.dataField.flag { true => A false => B null => B } }
    final A final B
  }`
  expect(await errors(source)).toEqual([])
  for (const invalid of [
    source.replace("null => B", ""),
    source.replaceAll("flag:", "flag?:"),
    source.replace("boolean", "number").replace("true => A false => B", "1 => A 2 => B"),
  ]) {
    expect(await errors(invalid)).toContainEqual(expect.stringMatching(/non-exhaustive/i))
    expect(await errors(invalid.replace(" } }\n    final", " _ => B } }\n    final"))).toEqual([])
  }
})

test("rejects a closed cycle of transient states", async () => {
  const source = `machine M {
    context { n: number = 1 }
    initial A
    choice A { match ctx.n { 1 => A _ => B } }
    choice B { match ctx.n { _ => A } }
  }`
  expect(await errors(source)).toContainEqual(expect.stringMatching(/cycl/i))
})

const completion = `machine M {
  context { id: string | null = null }
  actions { report(id: string) }
  guards { valid(id: string) }
  initial Parent("foo")
  state Parent(p: string) {
    initial P
    parallel P {
      region left { initial R choice R { match ctx.id { _ => End } } final End }
      region right { initial Done final Done }
      onDone -> Child
    }
    final Child
    onDone [guard valid(input.p)] -> Saved(input.p) assign { id = input.p } / report(input.p)
  }
  state Saved(id: string) where { id: string } { after 1s -> End }
  final End
}`

test("completion resolves siblings and reads only its declaring state's parameters", async () => {
  expect((await validateStatechartSource(completion)).diagnostics).toEqual([])
})

test.each([
  ["onDone -> Child", "onDone -> Child / report(input.p)", /input/],
  ["onDone -> Child", "onDone -> Child onDone -> End", /onDone/],
  ["Saved(input.p)", "Saved(event.output)", /event.output/],
  ["id = input.p", "id = null", /where.*id/],
  ["valid(input.p)", "valid(ctx.id)", /not assignable/],
  ["after 1s", "onDone", /onDone.*atomic/i],
] as const)("validates completion changing %s to %s", async (from, to, expected) => {
  expect(await errors(completion.replace(from, to))).toContainEqual(expect.stringMatching(expected))
})

test("a choice cannot loop through a container's default child", async () => {
  const source = `machine M {
    context { n: number = 1 }
    initial Parent
    state Parent { initial Route choice Route { match ctx.n { _ => Parent } } }
  }`
  expect(await errors(source)).toContainEqual(expect.stringMatching(/cycle/i))
})

test("choice writes preserve active sibling refinements in parallel regions", async () => {
  const source = `machine M {
    context { x: string | null = "ok" }
    initial P
    parallel P {
      region one { initial A state A where { x: string } }
      region two { initial R choice R { match ctx.x { _ => B assign { x = null } } } final B }
    }
  }`
  expect(await errors(source)).toEqual([expect.stringMatching(/A.*where.*x/)])
})

test("a choice ruleset needs a result even if no condition matches", async () => {
  const source = sample.replace("_ => Outcome.Ok", "ctx.amount > 0 => Outcome.Ok")
  expect(await errors(source)).toContainEqual(expect.stringMatching(/decide.*fallback/i))
})

test.each([
  "choice Route { match ctx.",
  "choice Route { match ctx.x { _ =>",
  "state Route { onDone ->",
])("recovers from incomplete input %s", async (fragment) => {
  const messages = await errors(`machine M { initial Route ${fragment}`)
  expect(messages.length).toBeGreaterThan(0)
  expect(messages.join("\n")).not.toMatch(/exception|TypeError|failed to validate/i)
})
