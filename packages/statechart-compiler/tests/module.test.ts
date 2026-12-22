import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem, URI } from "langium"
import { NodeFileSystem } from "langium/node"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import {
  compileMachineToXState,
  createStatechartServices,
  getModuleSymbols,
  type Model,
} from "../src/index.js"
import { validateStatechartSource } from "../src/browser.js"

test("module links shared types transitively and keeps machine internals private", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  await parse("newtype Key = string type Unused = string machine Child { type Local = string }", {
    documentUri: "file:///a/id.sc",
  })
  await parse("data Result { Ok(id: Key) Failed } type Answer = Result", {
    documentUri: "file:///a/result.sc",
  })
  await parse("machine Child {} type Other = number", { documentUri: "file:///b/id.sc" })
  const doc = await parse(
    `machine Main {
    context { value: Answer }
    ruleset decide -> Result { _ => Result.Ok(Key("x")) }
  }`,
    { documentUri: "file:///a/main.sc", validation: true },
  )
  expect(doc.diagnostics).toEqual([])
  const model = doc.parseResult.value
  expect(getModuleSymbols(model).machines.map((m) => m.name)).toEqual(["Child", "Main"])
  const code = compileMachineToXState(model.machines[0]!, model)
  expect(code).toContain("__KeyBrand")
  expect(code).toContain("__ResultBrand")
  expect(code).toContain("type Answer")
  expect(code).not.toMatch(/Unused|Local|Other/)
  const bad = await parse("type A = Local | Other | Child", {
    documentUri: "file:///a/bad.sc",
    validation: true,
  })
  expect(bad.diagnostics?.map((d) => d.message)).toEqual(
    ["Local", "Other", "Child"].map((name) => "Unknown type '" + name + "'."),
  )
})

test("disk updates refresh earlier documents and point at both duplicate names", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-module-"))
  try {
    const { DocumentBuilder, LangiumDocuments } =
      createStatechartServices(NodeFileSystem).shared.workspace
    const main = URI.file(join(dir, "main.sc"))
    const sibling = URI.file(join(dir, "types.sc"))
    writeFileSync(main.fsPath, "machine Main { context { id: Key } }")
    await DocumentBuilder.update([main], [])
    const doc = LangiumDocuments.getDocument(main)!
    expect(doc.diagnostics?.[0]?.message).toContain("Unknown type")
    writeFileSync(sibling.fsPath, "type Key = string")
    await DocumentBuilder.update([sibling], [])
    expect(doc.diagnostics).toEqual([])
    writeFileSync(sibling.fsPath, "type Main = string")
    await DocumentBuilder.update([sibling], [])
    for (const [a, b] of [
      [doc, LangiumDocuments.getDocument(sibling)!],
      [LangiumDocuments.getDocument(sibling)!, doc],
    ] as const) {
      const duplicate = a.diagnostics?.find((d) => d.code === "duplicate-module-symbol")
      expect(duplicate?.relatedInformation?.[0]?.location.uri).toEqual(b.uri.toString())
      expect(a.textDocument.getText(duplicate?.range)).toBe("Main")
    }
    await DocumentBuilder.update([], [sibling])
    expect(doc.diagnostics?.map((d) => d.message)).toEqual(["Unknown type 'Key'."])
    expect(getModuleSymbols(doc.parseResult.value as Model).models).toHaveLength(1)
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
})

test("concurrent single-source entry points do not share declarations", async () => {
  const [first, second] = await Promise.all([
    validateStatechartSource("type Key = string machine Demo {}"),
    validateStatechartSource("machine Demo { context { id: Key } }"),
  ])
  expect(first.ok).toBe(true)
  expect(second.diagnostics.map((d) => d.message)).toEqual(["Unknown type 'Key'."])
})

test("an invalid transitive type fails at its use without poisoning unrelated consumers", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  await parse("type MissingId = Typo type Fine = string", { documentUri: "file:///test/types.sc" })
  await parse("data RecordBox { Box(id:MissingId) }", { documentUri: "file:///test/box.sc" })
  const doc = await parse("machine Main { context { value: RecordBox } }", {
    documentUri: "file:///test/main.sc",
    validation: true,
  })
  expect(doc.diagnostics?.[0]?.message).toContain("Unknown type 'Typo'")
  expect(doc.textDocument.getText(doc.diagnostics?.[0]?.range)).toBe("RecordBox")
  const ok = await parse("machine Valid { context { value: Fine } }", {
    documentUri: "file:///test/valid.sc",
    validation: true,
  })
  expect(ok.diagnostics).toEqual([])
})
