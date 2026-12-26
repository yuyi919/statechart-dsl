import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"

const { Statechart } = createStatechartServices(EmptyFileSystem)
const parse = parseHelper<Model>(Statechart)
let moduleId = 0

async function complete(marked: string) {
  const source = `type Flag = boolean
    machine Other { guards { foreignGuard } ruleset foreignRule -> boolean { _ => false } }
    machine M {
      events { GO RETRY } internalEvents { NEXT } emitted { SENT }
      guards { canRetry isLocked check(n: number) }
      actors { load: number }
      ruleset needsReview -> boolean { _ => true }
      ruleset first strategy first -> Flag { _ => false }
      ruleset count -> number { _ => 0 }
      ruleset missing -> boolean { true => true }
      ruleset list strategy collect -> boolean { _ => true }
      ruleset fallible -> boolean fails unknown { _ => Result.Ok(true) }
      initial A
      state A { ${marked} }
      final B
    }`
  const doc = await parse(source.replace("^", ""), {
    documentUri: `file:///guards-${++moduleId}/model.sc`,
  })
  const completion = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(source.indexOf("^")),
  })
  return completion!.items
    .map(({ label, textEdit }) => {
      assert(textEdit && "range" in textEdit)
      expect(TextDocument.applyEdits(doc.textDocument, [textEdit])).toBe(
        source.replace(/\w*\^/, label),
      )
      return label
    })
    .sort()
}

test("event lists complete remaining public and internal triggers, then a shared guard", async () => {
  expect(await complete("on GO ^ -> B")).toContain("|")
  expect(await complete("on GO | ^ -> B")).toEqual(["NEXT", "RETRY"])
  expect(await complete("on GO | NEXT | R^ -> B")).toEqual(["RETRY"])
  expect(await complete("on GO | RETRY [not ruleset ^] -> B")).toEqual(["first", "needsReview"])
})

test("guard completion distinguishes the first position from nested operands and operators", async () => {
  const operands = ["!", "(", "canRetry", "check", "isLocked", "not", "ruleset"]
  expect(await complete("on GO [^] -> B")).toEqual(operands)
  expect(await complete("after 1s [ru^] -> B")).toEqual(["ruleset"])
  expect(await complete("onDone [canRetry and ^] -> B")).toEqual(operands)
  expect(await complete("invoke load { onDone [!(^)] -> B }")).toEqual(operands)
  expect(await complete("on GO [canRetry or not is^] -> B")).toEqual(["isLocked"])
  expect(await complete("on GO [!^")).toEqual(operands)
  expect(await complete("on GO [(check(1) or isLocked) ^] -> B")).toEqual(["and", "or"])
  expect(await complete("on GO [canRetry a^] -> B")).toEqual(["and"])
  expect(await complete("on GO [check(^)] -> B")).not.toContain("canRetry")
  expect(await complete("on GO [canRetry and !isLocked] -> ^")).toEqual(["A", "B"])
})

test("ruleset leaves propose only eligible local rules at any depth", async () => {
  expect(await complete("on GO [ruleset ^] -> B")).toEqual(["first", "needsReview"])
  expect(await complete("timeout 1s [ruleset ne^")).toEqual(["needsReview"])
  expect(await complete("on GO [ruleset needsReview ^] -> B")).toEqual(["and", "or"])
  expect(await complete("on GO [ruleset needsReview and ^] -> B")).toContain("canRetry")
  expect(await complete("on GO [not ruleset ^] -> B")).toEqual(["first", "needsReview"])
  expect(await complete("on GO -> match ^ { _ => B }")).toContain("count")
})

test("LSP definition, references and rename separate same-named host and ruleset guards", async () => {
  const model = (host: string, rule: string) => `machine M {
    events { GO }
    guards { ready ${host} }
    ruleset ${rule} -> boolean { _ => true }
    initial A
    state A {
      on GO [ready and not (${host} or !${host})] -> B
      on GO [ruleset ${rule} and (${host} or !ruleset ${rule})] -> B
    }
    final B
  }`
  const source = model("review", "review")
  const doc = await parse(source, { validation: true, documentUri: "file:///rename/model.sc" })
  expect(doc.diagnostics).toEqual([])
  const uri = doc.uri.toString()
  for (const [use, declaration, renamed] of [
    ["!review", "guards { ready review", model("updated", "review")],
    ["[ruleset review", "ruleset review", model("review", "updated")],
  ] as const) {
    const params = {
      textDocument: { uri },
      position: doc.textDocument.positionAt(source.indexOf(use) + use.length - 1),
    }
    const definitions = await Statechart.lsp.DefinitionProvider!.getDefinition(doc, params)
    expect(definitions?.map((link) => link.targetSelectionRange.end)).toEqual([
      doc.textDocument.positionAt(source.indexOf(declaration) + declaration.length),
    ])
    const references = await Statechart.lsp.ReferencesProvider!.findReferences(doc, {
      ...params,
      context: { includeDeclaration: true },
    })
    const edits = references.map(({ range }) => ({ range, newText: "updated" }))
    expect(TextDocument.applyEdits(doc.textDocument, edits)).toBe(renamed)
    const rename = await Statechart.lsp.RenameProvider!.rename(doc, {
      ...params,
      newName: "updated",
    })
    expect(TextDocument.applyEdits(doc.textDocument, rename!.changes![uri]!)).toBe(renamed)
  }
})
