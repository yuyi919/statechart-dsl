import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"

const { Statechart } = createStatechartServices(EmptyFileSystem)
const parse = parseHelper<Model>(Statechart)
let moduleId = 0

async function complete(marked: string, extra = "", insertions: Record<string, string> = {}) {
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
      ruleset list strategy collect -> boolean[] { _ => true }
      ruleset fallible -> boolean fails unknown { _ => Result.Ok(true) }
      ${extra}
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
        source.replace(/\w*\^/, insertions[label] ?? label),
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
  const operands = ["!", "(", "guard", "not", "ruleset", "toBe"]
  expect(await complete("on GO [^] -> B")).toEqual(operands)
  expect(await complete("after 1s [ru^] -> B")).toEqual(["ruleset"])
  expect(await complete("onDone [guard canRetry and ^] -> B")).toEqual(operands)
  expect(await complete("invoke load { onDone [!(^)] -> B }")).toEqual(operands)
  expect(await complete("on GO [guard canRetry or not guard is^] -> B")).toEqual(["isLocked"])
  expect(await complete("on GO [!^")).toEqual(operands)
  expect(await complete("on GO [(guard check(1) or guard isLocked) ^] -> B")).toEqual(["and", "or"])
  expect(await complete("on GO [guard canRetry a^] -> B")).toEqual(["and"])
  expect(await complete("on GO [guard check(^)] -> B")).not.toContain("canRetry")
  expect(await complete("on GO [guard canRetry and !guard isLocked] -> ^")).toEqual(["A", "B"])
})

test("ruleset leaves propose only eligible local rules at any depth", async () => {
  expect(await complete("on GO [ruleset ^] -> B")).toEqual(["first", "needsReview"])
  expect(await complete("timeout 1s [ruleset ne^")).toEqual(["needsReview"])
  expect(await complete("on GO [ruleset needsReview ^] -> B")).toEqual(["and", "or"])
  expect(await complete("on GO [ruleset needsReview and ^] -> B")).toContain("guard")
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
      on GO [guard ready and not (guard ${host} or !guard ${host})] -> B
      on GO [ruleset ${rule} and (guard ${host} or !ruleset ${rule})] -> B
    }
    final B
  }`
  const source = model("review", "review")
  const doc = await parse(source, { validation: true, documentUri: "file:///rename/model.sc" })
  expect(doc.diagnostics).toEqual([])
  const uri = doc.uri.toString()
  for (const [use, declaration, renamed] of [
    ["!guard review", "guards { ready review", model("updated", "review")],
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

test("predicate completions follow the local machine and host namespace", async () => {
  const extra = "predicate canRetry(a: boolean) { a } predicate accepts(a: boolean) { a }"
  expect(await complete("on GO [^] -> B", extra)).toContain("accepts")
  expect(await complete("on GO [^] -> B", extra)).not.toContain("canRetry")
  expect(await complete("on GO [guard ^] -> B", extra)).toEqual(["canRetry", "check", "isLocked"])
  expect(await complete("on GO [accepts(true) or ac^] -> B", extra)).toEqual(["accepts"])
  expect(await complete("on GO [accepts(ac^)] -> B", extra)).toEqual(["accepts"])
})

test("default guard links preserve context, parameters and shadowing when renamed", async () => {
  const source = `machine Gate {
    events { GO(n: number) }
    context { cap: number = 2 }
    predicate positive(n: number) { n > 0 }
    guards { allow(amount: number) { positive(amount) and amount <= ctx.cap } }
    initial Idle state Idle { on GO [guard allow(event.n)] -> Done } final Done
  }`
  const doc = await parse(source, {
    validation: true,
    documentUri: "file:///guard-defaults/main.sc",
  })
  expect(doc.diagnostics).toEqual([])
  const uri = doc.uri.toString()
  const at = (marker: string) => ({
    textDocument: { uri },
    position: doc.textDocument.positionAt(source.indexOf(marker) + marker.length - 1),
  })
  for (const [use, decl, name] of [
    ["guard allow", "guards { allow", "allow"],
    ["positive(amount", "allow(amount", "amount"],
    ["ctx.cap", "{ cap", "cap"],
    ["{ positive", "predicate positive", "positive"],
  ] as const) {
    const params = at(use)
    const definitions = await Statechart.lsp.DefinitionProvider!.getDefinition(doc, params)
    expect(definitions?.map((d) => d.targetSelectionRange.end)).toEqual([
      doc.textDocument.positionAt(source.indexOf(decl) + decl.length),
    ])
    const refs = await Statechart.lsp.ReferencesProvider!.findReferences(doc, {
      ...params,
      context: { includeDeclaration: true },
    })
    expect(refs.length).toBe(source.split(name).length - 1)
    const edit = await Statechart.lsp.RenameProvider!.rename(doc, { ...params, newName: "updated" })
    expect(TextDocument.applyEdits(doc.textDocument, edit!.changes![uri]!)).toBe(
      source.replaceAll(name, "updated"),
    )
  }
  expect(
    await Statechart.lsp.RenameProvider!.rename(doc, { ...at("allow(amount"), newName: "ctx" }),
  ).toBeUndefined()
})

test("predicate, parameter and field links rename only the selected declaration", async () => {
  const model = (name: string, x: string, field: string) => `type Request = { ${field}: number }
    machine M {
      events { GO(dataIn: Request) }
      guards { host }
      newtype Box = number
      predicate ${name}(${x}: Request) { ${x}.${field} > 0 }
      predicate sibling(row: Request) { ${name}(row) }
      facts(event: GO) { qualified = ${name}(event.dataIn) }
      initial A state A { on GO [${name}(event.dataIn)] -> B } final B
    }`
  const src = model("positive", "row", "total")
  const doc = await parse(src, { validation: true, documentUri: "file:///predicate/editor.sc" })
  expect(doc.diagnostics).toEqual([])
  const uri = doc.uri.toString()
  const at = (marker: string) => ({
    textDocument: { uri },
    position: doc.textDocument.positionAt(src.indexOf(marker) + marker.length - 1),
  })
  for (const [use, decl, expected] of [
    ["[positive", "predicate positive", model("updated", "row", "total")],
    ["{ row", "(row", model("positive", "updated", "total")],
    [".total", "{ total", model("positive", "row", "updated")],
  ] as const) {
    const params = at(use)
    const definition = await Statechart.lsp.DefinitionProvider!.getDefinition(doc, params)
    expect(definition?.map((link) => link.targetSelectionRange.end)).toEqual([
      doc.textDocument.positionAt(src.indexOf(decl) + decl.length),
    ])
    const refs = await Statechart.lsp.ReferencesProvider!.findReferences(doc, {
      ...params,
      context: { includeDeclaration: true },
    })
    expect(
      TextDocument.applyEdits(
        doc.textDocument,
        refs.map(({ range }) => ({ range, newText: "updated" })),
      ),
    ).toBe(expected)
    const edited = await Statechart.lsp.RenameProvider!.rename(doc, {
      ...params,
      newName: "updated",
    })
    expect(TextDocument.applyEdits(doc.textDocument, edited!.changes![uri]!)).toBe(expected)
  }
  for (const newName of ["Box", "host", "sibling", "toBe"])
    expect(
      await Statechart.lsp.RenameProvider!.rename(doc, { ...at("[positive"), newName }),
    ).toBeUndefined()
})

test("a built-in only completes on an unambiguous guard leaf and has no rename target", async () => {
  expect(await complete("on GO [not toB^] -> B")).toEqual(["toBe"])
  expect(await complete("on GO [guard check(toB^)] -> B")).not.toContain("toBe")
  expect(await complete("on GO [toBe(toB^)] -> B")).not.toContain("toBe")
  const shadow = "guards { toBe(a: number, b: number) }"
  expect(await complete("on GO [toB^] -> B", shadow)).not.toContain("toBe")
  expect(await complete("on GO [guard toB^] -> B", shadow)).toEqual(["toBe"])
  const source =
    'machine M { events { GO } initial A state A { on GO [toBe(event.type, "GO")] -> B } final B }'
  const doc = await parse(source, { validation: true, documentUri: "file:///builtin/model.sc" })
  expect(doc.diagnostics).toEqual([])
  const at = {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(source.indexOf("toBe")),
  }
  expect(await Statechart.lsp.RenameProvider!.prepareRename!(doc, at)).toBeUndefined()
  expect(
    await Statechart.lsp.RenameProvider!.rename(doc, { ...at, newName: "renamed" }),
  ).toBeUndefined()
  expect((await Statechart.lsp.DefinitionProvider!.getDefinition(doc, at)) ?? []).toEqual([])
})

test("only compatible event domains are offered in a rule guard", async () => {
  const extra = "ruleset go(event: GO) -> boolean { _ => true }"
  expect(await complete("on GO [ruleset ^] -> B", extra, { go: "go(event)" })).toContain("go")
  expect(await complete("on GO [ruleset g^(event)] -> B", extra)).toContain("go")
  expect(await complete("on GO -> match g^ { _ => B }", extra, { go: "go(event)" })).toContain("go")
  expect(await complete("on GO | RETRY [ruleset ^] -> B", extra)).not.toContain("go")
  expect(await complete("after 1ms [ruleset ^] -> B", extra)).not.toContain("go")
})
