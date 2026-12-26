import { readFileSync } from "node:fs"
import { join } from "node:path"
import { DocumentValidator, EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules } from "../src/browser.js"
import { createStatechartServices, type Model } from "../src/index.js"

const { Statechart } = createStatechartServices(EmptyFileSystem)
const parse = parseHelper<Model>(Statechart)
const code = "missing-rule-arm-separator"
let moduleId = 0
const model = (body: string, strategy = "") =>
  `machine M {
    context { n: number = 1 b: boolean = false }
    ruleset r ${strategy} -> number${strategy === "strategy collect" ? "[]" : ""} { ${body} }
  }`
const document = (source: string) =>
  parse(source, { documentUri: `file:///numeric-${++moduleId}/m.sc`, validation: true })

test.each([
  ["ctx.b => 1 ctx.n > 1 => 3", "ctx"],
  ["ctx.b => 1_000(1) == ctx.n => 3", "_000"],
  ["_ => 1 true => 3", "true"],
  ["| ctx.b => 1 | false => 2 not ctx.b => 3", "not"],
  ["ctx.b => 1 (ctx.b) => 3", "("],
  ["ctx.b => ctx.n (ctx.b) => 3", "("],
  ["ctx.b => ctx.n (ctx.n == 1) => 3", "("],
  ["ctx.b => ctx.n (!ctx.b) => 3", "("],
  ["ctx.b => ctx.n (ctx.n is _) => 3", "("],
  ["ctx.b => ctx.n (ctx is {n} where n > 0) => 3", "("],
  ["ctx.b => 1 ctx is {n} where n > 0 => n", "ctx"],
  ["ctx.b => ctx.n(1,2) -1 == ctx.n => 2 _ => 0", "-"],
  ["ctx.b => (ctx.n - 1) -1 == ctx.n => 2 _ => 0", "-"],
  ["ctx.b => ctx.n(1) -1 == ctx.n => 2 _ => 0", "=="],
  ["ctx.b => ctx.n -1 -2 == ctx.n => 2 _ => 0", "=="],
  ...["", " ", "\n", " /* | => */ ", "// | =>\n"].map(
    (gap) => [`ctx.b => ctx.n${gap}-1 == ctx.n => 2 _ => 0`, "-"] as const,
  ),
] as const)("points out the missing pipe without guessing the split in %s", async (body, token) => {
  const doc = await document(model(body))
  expect(doc.parseResult.parserErrors.length).toBeGreaterThan(0)
  const issues = doc.diagnostics!.filter((d) => d.code === code)
  expect(issues).toHaveLength(1)
  const [issue] = issues
  assert(issue)
  expect(issue.severity).toBe(1)
  expect(issue.data.code).toBe(DocumentValidator.ParsingError)
  expect(issue.message).toContain("subsequent ruleset condition with '|'")
  expect(doc.textDocument.getText(issue.range)).toBe(token)
})

test.each(["first", "sum", "max", "collect"])(
  "browser reports the same %s syntax error and exact token span",
  async (strategy) => {
    const src = model("ctx.b => 2\n    false => 3", "strategy " + strategy)
    const result = await loadLiveRules(src)
    expect(result.ok).toBe(false)
    expect(result.diagnostics.filter((item) => item.severity === "error")).toHaveLength(1)
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code,
        severity: "error",
        line: 4,
        column: 5,
        endLine: 4,
        endColumn: 10,
      }),
    )
  },
)

test.each([
  ["ctx.n > 1 => facts.a", "ctx"],
  ["facts.a == 1 => ctx.n", "facts"],
  ["-1 == facts.a => 2", "-"],
  ["(facts.a == 1) => 2", "("],
  ["ctx is { n } where n > 1 => facts.a", "ctx"],
])("recovers when facts in a missing arm looks like a new declaration: %s", async (arm, token) => {
  const src = `machine M {
    context { n: number = 1 }
    facts { a = ctx.n }
    ruleset r -> number { ctx.n == 0 => 0 /* gap */ ${arm} _ => -1 }
    ruleset next -> number { _ => facts.a }
  }`
  const doc = await document(src)
  expect(doc.diagnostics?.map((d) => [d.code, doc.textDocument.getText(d.range)])).toEqual([
    [code, token],
  ])
  expect((await document(src.replace(arm, "| " + arm))).diagnostics).toEqual([])
})

test("separator recovery preserves independent syntax errors", async () => {
  const src = model("ctx.b => 1 ctx.n > 1 => facts.a _ => 3") + "\nmachine Incomplete { state }"
  const doc = await document(src)
  const errors = doc.diagnostics!.filter((d) => d.severity === 1)
  expect(errors.some((d) => d.code === code)).toBe(true)
  expect(
    errors.some((d) => d.code !== code && d.data?.code === DocumentValidator.ParsingError),
  ).toBe(true)
})

test.each([
  model("ctx.b ctx.b", "strategy count"),
  model("ctx.b => 1", "strategy count"),
  model("ctx.b => 1_000"),
  model("ctx.b => 1 + | false => 3"),
  model("ctx.b => 1 == 3"),
  model("ctx.b => 3 => 4"),
  model("ctx.b => ctx.n--1 == ctx.n => 3"),
  model('ctx.b => 1 typo /* => */ "=>" _ => 0'),
  model("ctx.b => ctx.n(1 == ctx.n) | false => 3"),
  model("ctx.b => 1 | (ctx.n > ) => 3"),
  model("ctx.b => 1 | false 2 => 3"),
  model("ctx.b => 1 - 2 < 0 | false => 0"),
  model("ctx.b => 1 - 2 < 0 _ => 0"),
])("preserves unrelated parser errors in %s", async (source) => {
  const doc = await document(source)
  expect(doc.parseResult.parserErrors.length).toBeGreaterThan(0)
  expect(doc.diagnostics!.map((d) => d.code)).not.toContain(code)
})

async function complete(marked: string) {
  const src = model(marked)
  const doc = await document(src.replace("^", ""))
  const result = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(src.indexOf("^")),
  })
  return result!.items.map(({ label, textEdit }) => {
    assert(textEdit && "range" in textEdit)
    expect(TextDocument.applyEdits(doc.textDocument, [textEdit])).toBe(src.replace("^", label))
    return label
  })
}

test("valued rules offer a pipe after a result and conditions after the pipe", async () => {
  expect(await complete("ctx.b => 1.25 ^")).toContain("|")
  expect(await complete("ctx.b => ctx.n - 2 /* next */ ^")).toContain("|")
  expect(await complete("ctx.b => 1 | ^")).toEqual(expect.arrayContaining(["not", "true"]))
  expect(await complete("ctx.b => 1 | ^")).not.toContain("|")
  expect(await complete("ctx.b ^")).not.toContain("|")
  expect(await complete("ctx.b => ctx.n + ^")).not.toContain("|")
})

test("definition and rename keep arithmetic separate from the action slash", async () => {
  const source = `machine M {
    context { n: number = 1 }
    events { GO }
    actions { record(x: number) }
    initial A
    state A { on GO -> S(ctx.n / 2) / record(ctx.n - 0.5) }
    state S(x: number) { after 500ms -> A }
  }`
  const doc = await document(source)
  expect(doc.diagnostics).toEqual([])
  const uri = doc.uri.toString()
  const params = {
    textDocument: { uri },
    position: doc.textDocument.positionAt(source.indexOf("/ record") + 2),
  }
  const definitions = await Statechart.lsp.DefinitionProvider!.getDefinition(doc, params)
  expect(definitions?.map((link) => link.targetSelectionRange.start)).toEqual([
    doc.textDocument.positionAt(source.indexOf("record")),
  ])
  const rename = await Statechart.lsp.RenameProvider!.rename(doc, { ...params, newName: "log" })
  expect(TextDocument.applyEdits(doc.textDocument, rename!.changes![uri]!)).toBe(
    source.replaceAll("record", "log"),
  )
})

test("TextMate matches whole numbers and operators without splitting names, timers or arrows", () => {
  const { patterns } = JSON.parse(
    readFileSync(join(import.meta.dirname, "../syntaxes/statechart.tmLanguage.json"), "utf8"),
  ) as { patterns: { name?: string; match?: string; include?: string }[] }
  const pattern = (name: string) => {
    const match = patterns.find((item) => item.name === name)?.match
    assert(match)
    return new RegExp(match, "g")
  }
  expect(patterns[0]?.include).toBe("#comments")
  expect(
    "1 -2.30 .4 5. 1_000 _1 ctx.n2 ctx.5 500ms 10s 0.5s".match(
      pattern("constant.numeric.statechart"),
    ),
  ).toEqual(["1", "2.30"])
  expect("on A | B".match(pattern("keyword.operator.statechart"))).toEqual(["|"])
  expect("a+b--1*2/3 -> =>".match(pattern("keyword.operator.statechart"))).toEqual([
    "+",
    "-",
    "-",
    "*",
    "/",
  ])
})
