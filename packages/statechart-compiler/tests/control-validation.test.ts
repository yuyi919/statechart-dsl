import { expect, test } from "vite-plus/test"
import { Diagnostic } from "vscode-languageserver"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { createStatechartServices, type Model } from "../src/index.js"

async function errors(source: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source, { validation: true })
  expect(doc.parseResult.parserErrors).toEqual([])
  return doc.diagnostics?.filter((d) => d.severity === 1).map((d) => Diagnostic.getMessageString(d))
}

const sample = `machine M {
  events { RESET(id: number) KEEP PATCH }
  context { name: string | null = "ok" }
  guards { valid(n: number) }
  actions { log(n: number) }
  initial A(1)
  state A(n: number) {
    initial B
    tags "ready", "busy"
    on RESET -> A(event.id) reenter assign { name = "ok" }
    on KEEP [guard valid(input.n)] / log(input.n)
    on PATCH assign { name = "ok" }
    after 1s -> A
    timeout 15m [guard valid(input.n)] -> A(input.n) reenter assign { name = "ok" }
    state B where { name: string } {
      on KEEP -> A
      on RESET -> A(event.id) reenter
    }
  }
}`

test("explicit reentry provides fresh state input and targetless edges retain active states", async () => {
  expect(await errors(sample)).toEqual([])
})

test.each([
  ["A(event.id) reenter", "A reenter", /A.*expects 1/],
  ["A(input.n) reenter", 'A("bad") reenter', /not assignable/],
  ["on KEEP -> A", "on KEEP -> A reenter", /A.*expects 1/],
  ["on KEEP -> A", "on KEEP -> A(1)", /already active/],
  ["after 1s", "timeout 1s", /timeout.*A/i],
  ["after 1s -> A", "after 1s -> B reenter", /input.*ancestor.*A/i],
  ['PATCH assign { name = "ok" }', "PATCH assign { name = null }", /B.*where/],
  ["on KEEP -> A", "on KEEP assign { name = null }", /B.*where/],
] as const)("checks %s changed to %s", async (from, to, message) => {
  expect(await errors(sample.replace(from, to))).toContainEqual(expect.stringMatching(message))
})

const history = `machine Flow {
  context { name: string | null = null }
  initial Out
  state Out { after 1s -> A.last assign { name = "restored" } }
  state A {
    initial First
    history shallow last -> First
    state First
    state Second {
      initial Inner(1)
      state Inner(n: number) where { name: string }
    }
  }
}`

test("shallow restoration reuses the nested initial transition with its input", async () => {
  expect(await errors(history)).toEqual([])
  expect(
    await errors(history.replace("-> A.last", "-> A").replace("initial First", "initial last")),
  ).toEqual([])
})

test.each([
  ["shallow", "deep", /history.*input.*Inner/i],
  ["state First", "state First(n: number)", /history.*input.*First/i],
  ["state Second", "state Second(n: number)", /history.*input.*Second/i],
  ["state A", "state A(n: number)", /input.*ancestor.*A/i],
  ["-> First", "-> last", /history.*sibling/i],
  ["-> First", "-> Out", /history.*sibling/i],
  ["-> First", "-> A.Second.Inner", /history.*sibling/i],
  ["A.last assign", "A.last reenter assign", /reenter.*history/i],
  [' assign { name = "restored" }', "", /Inner.*where/],
] as const)("guards history changing %s to %s", async (from, to, message) => {
  expect(await errors(history.replace(from, to))).toContainEqual(expect.stringMatching(message))
})

test("deep history checks non-initial descendants in parallel regions", async () => {
  const source = `machine M {
    context { name: string | null = null }
    initial Idle
    state Idle { after 1s -> Active.last }
    state Active {
      initial Work
      history deep last -> Work
      parallel Work {
        region Left { initial A state A }
        region Right { initial B state B state C where { name: string } }
      }
    }
  }`
  expect(await errors(source)).toContainEqual(expect.stringMatching(/C.*where/))
  expect(await errors(source.replace("deep", "shallow"))).toEqual([])
  expect(await errors(source.replace("Active.last", 'Active.last assign { name = "ok" }'))).toEqual(
    [],
  )
})

test("a history default cannot hide a closed choice cycle", async () => {
  const source = `machine M {
    context { ok: boolean = true }
    initial A
    state A {
      initial last
      history deep last -> Route
      choice Route { match ctx.ok { _ => last } }
    }
  }`
  expect(await errors(source)).toContainEqual(expect.stringMatching(/cycle/))
})

test("history declarations do not count as additional initial candidates", async () => {
  const source = `machine M {
    initial A
    state A { history shallow last -> First state First }
  }`
  expect(await errors(source)).toEqual([])
  expect(await errors(source.replace("state First", "state First state Next"))).toContainEqual(
    expect.stringMatching(/initial/),
  )
})

test("first entry through history validates the default, then restores all possible states", async () => {
  const source = `machine M {
    context { name: string | null = null }
    initial A
    state A {
      initial last
      history deep last -> First
      state First
      state Second where { name: string }
    }
  }`
  expect(await errors(source)).toEqual([])
  expect(await errors(source.replace("-> First", "-> Second"))).toContainEqual(
    expect.stringMatching(/Second.*where/),
  )
  expect(
    await errors(source.replace("state First", "state First { after 1s -> A }")),
  ).toContainEqual(expect.stringMatching(/Second.*where/))
})

test("event match reentry and targetless invoke, timer and completion branches validate their scopes", async () => {
  const source = `machine M {
    events { RESET }
    actions { log(n: number) }
    actors { work: Promise<number> }
    ruleset pick -> number { _ => 1 }
    initial A(1)
    state A(n: number) {
      invoke work { onDone / log(event.output) }
      on RESET -> match pick { _ => A(input.n) reenter }
      timeout 1m / log(input.n)
      onDone / log(input.n)
      final F
    }
  }`
  expect(await errors(source)).toEqual([])
  expect(await errors(source.replace("A(input.n)", "A"))).toContainEqual(
    expect.stringMatching(/A.*expects 1/),
  )
})
