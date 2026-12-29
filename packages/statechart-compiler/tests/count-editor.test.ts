import { readFileSync } from "node:fs"
import { join } from "node:path"
import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"
import { isRuleStrategy } from "../src/language/generated/ast.js"

const { Statechart } = createStatechartServices(EmptyFileSystem)
const parse = parseHelper<Model>(Statechart)
let moduleId = 0

async function complete(marked: string) {
  const source = `machine M {
    context { count: boolean = true fails: boolean = false }
    ruleset count strategy ${marked} }`
  const doc = await parse(source.replace("^", ""), {
    documentUri: `file:///count-${++moduleId}/m.sc`,
  })
  const result = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(source.indexOf("^")),
  })
  return result!.items
    .map(({ label, textEdit }) => {
      assert(textEdit && "range" in textEdit)
      expect(TextDocument.applyEdits(doc.textDocument, [textEdit])).toBe(
        source.replace(/\w*\^/, label),
      )
      return label
    })
    .sort()
}

test("the count signature suggests number and no failure clause", async () => {
  expect(await complete("^")).toEqual(["collect", "count", "first", "max", "sum"])
  expect(await complete("cou^")).toEqual(["count"])
  expect(await complete("count -> ^")).toEqual(["number"])
  expect(await complete("count -> num^ { true }")).toEqual(["number"])
  expect(await complete("count -> number^")).toEqual(["number"])
  expect(await complete("count -> /* return */ ^ { true }")).toEqual(["number"])
  expect(await complete("count -> number ^")).toEqual([])
  expect(await complete("count -> number | ^")).toEqual([])
  expect(await complete("count -> number f^ { true }")).not.toContain("fails")
  expect(await complete("first -> number ^")).toContain("fails")
})

test.each([
  ["boolean { true }", "boolean"],
  ["number fails unknown { true }", "unknown"],
  ["number { | true => 1 }", "=>"],
  ["number { | _ }", "_"],
  ["number { true false }", "false"],
])("count diagnostics highlight the invalid token in %s", async (suffix, token) => {
  const source = `machine M { ruleset tally strategy count -> ${suffix} }`
  const doc = await parse(source, {
    documentUri: `file:///issue-${++moduleId}/m.sc`,
    validation: true,
  })
  const errors = doc.diagnostics!.filter((d) => d.severity === 1)
  expect(errors.map((d) => doc.textDocument.getText(d.range))).toEqual([token])
})

test("count arms suggest conditions and pipes, preserving contextual path segments", async () => {
  const start = await complete("count -> number { ^ }")
  expect(start).toEqual(expect.arrayContaining(["|", "not", "true", "false"]))
  expect(start).not.toContain("_")
  const next = await complete("count -> number { | ctx.count ^ }")
  expect(next).toEqual(["and", "is", "or", "|"])
  expect(await complete("count -> number { ctx.count | ^ }")).toEqual(
    expect.arrayContaining(["not", "true", "false"]),
  )
  expect(await complete("count -> number { ctx.count | true ^ }")).toContain("|")
  expect(await complete("count -> number { | ctx.^ }")).toEqual(
    expect.arrayContaining(["count", "fails"]),
  )
  expect(await complete("sum -> number { | ctx.count ^ }")).not.toContain("|")
})

test("count remains a name and renaming the rule leaves its strategy and other slots intact", async () => {
  const model = (name: string) => `machine M {
    context { count: boolean = true }
    events { count(count: boolean) }
    guards { count next }
    delays { later count }
    actions { count then }
    facts(event: count) { count = ctx.count and event.count }
    ruleset ${name}(event: count) strategy count -> number { | facts.count }
    initial count
    state count {
      on count [guard count] -> count / count
      on count -> match ${name}(event) { _ => Done }
      after count -> Done
    }
    final Done
  }`
  const source = model("count")
  const doc = await parse(source, { documentUri: "file:///renaming/count.sc", validation: true })
  expect(doc.diagnostics).toEqual([])
  const uri = doc.uri.toString()
  const params = {
    textDocument: { uri },
    position: doc.textDocument.positionAt(source.indexOf("match count") + "match ".length),
  }
  const definitions = await Statechart.lsp.DefinitionProvider!.getDefinition(doc, params)
  expect(definitions?.map((link) => link.targetSelectionRange.start)).toEqual([
    doc.textDocument.positionAt(source.indexOf("ruleset count") + "ruleset ".length),
  ])
  const rename = await Statechart.lsp.RenameProvider!.rename(doc, { ...params, newName: "total" })
  expect(TextDocument.applyEdits(doc.textDocument, rename!.changes![uri]!)).toBe(model("total"))
})

test("the generated strategy type and TextMate dictionary cover count as a whole word", () => {
  expect(isRuleStrategy("count")).toBe(true)
  const { patterns } = JSON.parse(
    readFileSync(join(import.meta.dirname, "../syntaxes/statechart.tmLanguage.json"), "utf8"),
  ) as { patterns: { name?: string; match?: string }[] }
  const keyword = patterns.find((p) => p.name === "keyword.control.statechart")?.match
  assert(keyword)
  expect("strategy count counter discount count_2".match(new RegExp(keyword, "g"))).toEqual([
    "strategy",
    "count",
  ])
})
