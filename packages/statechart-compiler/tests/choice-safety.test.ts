import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

async function errors(source: string) {
  const { diagnostics } = await validateStatechartSource(source)
  return diagnostics.filter((d) => d.severity === "error").map((d) => d.message)
}

test("a parallel entry with a stable sibling still runs the other region's initial choice", async () => {
  const source = `machine M {
    context { n: number = 1 }
    initial Route
    choice Route { match ctx.n { _ => P } }
    parallel P {
      region one { initial A state A }
      region two { initial Nested state Nested { choice B { match ctx.n { _ => Route } } } }
    }
    final End
  }`
  expect(await errors(source)).toContainEqual(expect.stringMatching(/cycle/i))
  expect(await errors(source.replace("_ => Route", "1 => Route _ => End"))).toEqual([])
})

test.each(['"true"', "number", "Other.Ok", "{ missing }"])(
  "rejects %s on a boolean choice",
  async (pattern) => {
    const source = `data Other { Ok }
  machine M {
    context { ok: boolean = true }
    initial Route
    choice Route { match ctx.ok { ${pattern} => A _ => B } }
    final A final B
  }`
    expect(await errors(source)).toContainEqual(expect.stringMatching(/pattern/i))
  },
)

test.each(["Some.Fail(1)", "Some.Fail(reason: 1)"])(
  "rejects impossible payloads in %s",
  async (pattern) => {
    const source = `data Some { Fail(reason: string) }
  machine M {
    context { result: Some = Some.Fail("x") }
    initial Route
    choice Route { match ctx.result { ${pattern} => A _ => B } }
    final A final B
  }`
    expect(await errors(source)).toContainEqual(expect.stringMatching(/pattern/i))
  },
)

test("a choice must select a target and cannot retain an active ancestor's input", async () => {
  const source = `machine M {
    context { ok: boolean = true }
    initial Parent(1)
    state Parent(n: number) {
      choice Route { match ctx.ok { true => Parent assign { ok = false } false => End } }
    }
    final End
  }`
  expect(await errors(source)).toContainEqual(expect.stringMatching(/choice.*Parent.*input/i))
  expect(await errors(source.replace("=> Parent", "=> Route"))).toEqual([])
})

test("onDone assignments must preserve active parent and parallel sibling refinements", async () => {
  const source = `machine M {
    context { x: string | null = "ok" }
    initial P
    parallel P {
      region one { initial A state A where { x: string } }
      region two {
        initial B
        state B where { x: string } {
          initial C
          state C { final F onDone -> End assign { x = null } }
          final End
        }
      }
    }
  }`
  expect(await errors(source)).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/A.*where.*x/),
      expect.stringMatching(/B.*where.*x/),
    ]),
  )
})

test("collect always selects an array even with a scalar result declaration", async () => {
  const source = `machine M {
    ruleset flags strategy collect -> boolean[] { _ => true }
    initial Route
    choice Route { match flags { true => A false => B } }
    final A final B
  }`
  expect(await errors(source)).toContainEqual(expect.stringMatching(/non-exhaustive/i))
  expect(await errors(source.replace("true => A false => B", "_ => A"))).toEqual([])
})

test("primitive patterns cover their literal subsets", async () => {
  const source = `machine M {
    context { status: "open" | "closed" | null = null }
    initial Route
    choice Route { match ctx.status { string => A null => B } }
    final A final B
  }`
  expect(await errors(source)).toEqual([])
})
