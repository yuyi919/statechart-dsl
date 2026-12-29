import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { loadLiveRules, validateStatechartSource } from "../src/browser.js"
import { createStatechartServices } from "../src/index.js"

const model = (expr: string) => `type Price = number
data Stage { Empty Ready(value: number) }
data Other { Empty }
newtype Cost = number
machine Compare {
  context { xx: Price = 1 label: string = "1" stage: Stage = Stage.Empty }
  facts { copy = ctx.xx wrong = ${expr} }
  ruleset check -> boolean { facts.wrong => true | _ => false }
}`

test("the editor and live validator reject a scalar compared to the entire context", async () => {
  const source = model("ctx.xx == ctx")
  const parse = parseHelper(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source, { validation: true })
  const code = "incompatible-comparison"
  expect(doc.diagnostics).toMatchObject([{ code, severity: 1 }])
  const d = doc.diagnostics![0]!
  expect(doc.textDocument.getText(d.range)).toBe("ctx")
  expect(d.message).toMatch(/==.*number.*record/)
  const live = await loadLiveRules(source)
  expect(live).toMatchObject({
    ok: false,
    diagnostics: [
      {
        code,
        severity: "error",
        message: d.message,
        line: d.range.start.line + 1,
        column: d.range.start.character + 1,
        endColumn: d.range.end.character + 1,
      },
    ],
  })
})

test.each([
  "ctx == ctx.xx",
  'ctx.xx == "1"',
  "facts.copy != ctx.label",
  "ctx.xx + 1 == true",
  "ctx.label < ctx.xx",
  "ctx.stage >= ctx.stage",
  "true <= false",
  "null > 0",
  "ctx.xx == null",
  "Cost(1) == 1",
  "ctx.stage == Other.Empty",
  "ctx.stage == Option.None",
  "Option.None != Result.Ok(1)",
])("rejects incompatible operands in %s", async (expression) => {
  expect((await validateStatechartSource(model(expression))).diagnostics).toMatchObject([
    { code: "incompatible-comparison", severity: "error" },
  ])
})

test("only diagnose proven conflicts, not literal ranges, aliases, open inputs or overlapping unions", async () => {
  const source = `type Amount = 0.25 | 0.5
  type Node = { next?: Node, name?: string }
  data Stage { Empty Ready(value: number) }
  machine Compare {
    events { A(x: Amount, a: number | string, b: boolean | string, rec: Node, raw: unknown) B }
    context { stage: Stage = Stage.Empty opt: number | null = null }
    facts(event: A | B) {
      boundary = event.x != 0 and 0.25 == 0.5
      shared = event.a == event.b
      optional = event.rec.name < "m"
      tags = ctx.stage == Stage.Empty and Option.None != Option.Some(1)
      dynamic = event.raw == 0 and event.raw > 0
      empty = ctx.opt == null or null == ctx.opt
      order = event.type >= "A" and ctx.opt < 2
      records = ctx == ctx and event.rec == event.rec.next
      guard = Option.Some(1) is Option.Some(ctx) where ctx > 0
    }
    initial Active
    state Active { on A -> Active on B -> Active }
  }`
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
})

test("rules and all where sites use the current scope after narrowing", async () => {
  const source = `type Row = { id: string | number }
  machine Probe {
    events { READ(row: Row) }
    actors { load: Row }
    context { current: Row | undefined }
    ruleset check(event: READ) -> boolean {
      event.row is { id } where id is number and id == "1" => true
      | not (event.type == 1) => false
      | _ => false
    }
    initial Start
    state Start {
      on READ -> Route
      invoke load { onDone -> match event.output {
        { id } where id is number and id == "1" => End
        _ => Start
      } }
    }
    choice Route { match ctx.current {
      { id } where id is number and id == "1" => End
      _ => Start
    } }
    final End
  }`
  const bad = await validateStatechartSource(source)
  expect(bad.diagnostics.map((d) => d.code)).toEqual(Array(4).fill("incompatible-comparison"))
  const fixed = source
    .replaceAll('id == "1"', "id == 1")
    .replace("event.type == 1", 'event.type == "READ"')
  expect((await validateStatechartSource(fixed)).diagnostics).toEqual([])
})

test("an unresolved path or malformed operand retains its own diagnostic", async () => {
  for (const expr of ["ctx.typo == 1", "ctx.xx ==", 'ctx.xx == "1" + 2']) {
    const result = await validateStatechartSource(model(expr))
    expect(result.ok).toBe(false)
    expect(result.diagnostics.map((d) => d.code)).not.toContain("incompatible-comparison")
  }
})
