import { globSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  AstUtils,
  CstUtils,
  EmptyFileSystem,
  TextDocument,
  URI,
  type LangiumDocument,
} from "langium"
import { expect, test } from "vite-plus/test"
import { createStatechartServices } from "../src/index.js"
import { symbolsFor } from "../src/language/editor-symbols.js"

const root = resolve(import.meta.dirname, "../../..")
const files = globSync(
  ["examples/models/**/*.sc", "skills/stateclause/examples/**/*.sc", "scripts/effect-pkg/**/*.sc"],
  { cwd: root },
).sort()
const options = { tabSize: 2, insertSpaces: true }

async function workspace(files: string[], sources: string[]) {
  const { shared, Statechart } = createStatechartServices(EmptyFileSystem)
  const { LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = shared.workspace
  const docs = files.map((file, i) => {
    const doc = LangiumDocumentFactory.fromString(sources[i]!, URI.file(resolve(root, file)))
    LangiumDocuments.addDocument(doc)
    return doc
  })
  await DocumentBuilder.build(docs, { validation: true })

  function snapshot(doc: LangiumDocument) {
    const model = doc.parseResult.value
    const leaves = CstUtils.flattenCst(model.$cstNode!).toArray()
    const { targets } = symbolsFor(model)!
    const at = (p: { line: number; character: number }) => {
      const offset = doc.textDocument.offsetAt(p)
      return leaves.findIndex((leaf) => leaf.end > offset)
    }
    // The serializer stores native references as document URI + AST path.
    // Check StateClause's custom symbol links separately, per lexical token.
    const ast = Statechart.serializer.JsonSerializer.serialize(model, {
      refText: true,
      comments: true,
    })
    const tokens = leaves.map((leaf, i) => {
      const target = targets.get(leaf)
      const symbol =
        target &&
        AstUtils.getDocument(target).uri.toString() +
          "#" +
          Statechart.workspace.AstNodeLocator.getAstNodePath(target)
      const anchor = leaf.hidden && [
        leaves[i - 1]?.range.end.line === leaf.range.start.line,
        leaf.range.end.line === leaves[i + 1]?.range.start.line,
      ]
      return [leaf.tokenType.name, leaf.text, leaf.astNode.$type, symbol, anchor]
    })
    const diagnostics = doc.diagnostics?.map(({ range, ...d }) => [
      at(range.start),
      at(range.end),
      d,
    ])
    return { ast, tokens, diagnostics }
  }

  async function format(doc: LangiumDocument) {
    const edits = await Statechart.lsp.Formatter!.formatDocument(doc, {
      textDocument: { uri: doc.uri.toString() },
      options,
    })
    let end = 0
    for (const edit of edits) {
      const start = doc.textDocument.offsetAt(edit.range.start)
      const text = doc.textDocument.getText(edit.range)
      if (start < end || /\S/.test(edit.newText + text) || text === edit.newText)
        throw new Error(
          `Unexpected formatting edit in ${doc.uri.toString()}: ${JSON.stringify(edit)}`,
        )
      end = doc.textDocument.offsetAt(edit.range.end)
    }
    return edits
  }
  return { docs, snapshot, format }
}

async function roundTrip(files: string[], sources: string[]) {
  const before = await workspace(files, sources)
  const formatted = await Promise.all(
    before.docs.map(async (doc, i) => {
      expect(doc.parseResult.lexerErrors, files[i]).toEqual([])
      expect(doc.parseResult.parserErrors, files[i]).toEqual([])
      return TextDocument.applyEdits(doc.textDocument, await before.format(doc))
    }),
  )
  const after = await workspace(files, formatted)
  for (const [i, doc] of after.docs.entries()) {
    expect(after.snapshot(doc), files[i]).toEqual(before.snapshot(before.docs[i]!))
    expect(await after.format(doc), files[i]).toEqual([])
  }
  return formatted
}

test("all model, package fixture and portable Skill modules keep their AST, links, comments and diagnostics", async () => {
  expect(files.length).toBeGreaterThanOrEqual(47)
  const sources = files.map((file) => readFileSync(resolve(root, file), "utf8"))
  await roundTrip(files, sources)
}, 30000)

test("same-directory symbols, semantic diagnostics and comment anchors survive whitespace edits", async () => {
  const sources = [
    `/** Price */ type Price={amount:number}
machine Quote{input{price:Price}output:number initial End final End output input.price.amount}`,
    `machine Buy{context{p:Price}actors{charge: string failure unknown}
    initial Start state Start{invoke q: Quote(price:ctx . p){onDone ->End onError->End}} final End}`,
    `type Price={amount:string} machine Other{events{GO(price:Price)} initial A state A{on GO ->Nowhere}}`,
  ]
  const formatted = await roundTrip(["test/quote.sc", "test/buy.sc", "isolated/quote.sc"], sources)
  expect(formatted[1]).toContain("charge: string failure unknown")
  expect(formatted[1]).toContain("invoke q: Quote(price: ctx.p)")
  expect(formatted[2]).toContain("on GO -> Nowhere")
})
