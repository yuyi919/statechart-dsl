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
    validation: true,
  })
  await parse("data Outcome { Ok(id: Key) Failed } type Answer = Outcome", {
    documentUri: "file:///a/result.sc",
    validation: true,
  })
  await parse("machine Child {} type Other = number", { documentUri: "file:///b/id.sc" })
  const doc = await parse(
    `machine Main {
    context { value: Answer = Outcome.Failed }
    ruleset decide -> Outcome { _ => Outcome.Ok(Key("x")) }
  }`,
    { documentUri: "file:///a/main.sc", validation: true },
  )
  expect(doc.diagnostics).toEqual([])
  const model = doc.parseResult.value
  expect(getModuleSymbols(model).machines.map((m) => m.name)).toEqual(["Child", "Main"])
  const code = compileMachineToXState(model.machines[0]!, model)
  expect(code).toContain("$brand$Key")
  expect(code).toContain("$brand$Outcome")
  expect(code).toContain("type Answer")
  expect(code).toContain("implementMain")
  expect(code).not.toMatch(/Unused|Local|Other|implementChild/)
  expect(compileMachineToXState(model.machines[0]!)).toBe(code)
  const rollback = compileMachineToXState(model.machines[0]!, model, "v5")
  expect(rollback).toContain("__KeyBrand")
  expect(rollback).toContain("__OutcomeBrand")
  expect(rollback).not.toMatch(/Unused|Local|Other|childMachine/)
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

test("a shared alias cannot mask a built-in in a dependent document", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  await parse("type unknown = string type Reply = unknown type Id = number", {
    documentUri: "file:///a/shared.sc",
  })
  const doc = await parse("machine M { actors { load: number fails Reply } }", {
    documentUri: "file:///a/main.sc",
    validation: true,
  })
  expect(doc.diagnostics).toEqual([
    expect.objectContaining({
      severity: 1,
      message: expect.stringContaining("built-in type 'unknown'"),
    }),
  ])
  expect(doc.textDocument.getText(doc.diagnostics![0]!.range)).toBe("Reply")
  const other = await parse("type Key = Id", {
    documentUri: "file:///a/other.sc",
    validation: true,
  })
  expect(other.diagnostics).toEqual([])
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

test("private type names must be unique within each generated machine", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  await parse("type Token = string", { documentUri: "file:///a/base.sc" })
  await parse("type Box = { payload: Token }", { documentUri: "file:///a/box.sc" })
  const doc = await parse(
    `
    machine A { type Token = number events { E(box: Box) } }
    machine B { type Token = number events { E(id: Token) } }
    machine C { type X = number newtype X = string }
  `,
    { documentUri: "file:///a/main.sc", validation: true },
  )
  const errors = doc.diagnostics ?? []
  expect(errors.map((d) => doc.textDocument.getText(d.range))).toEqual(["Token", "X", "X"])
  expect(errors[0]?.relatedInformation?.[0]?.location.uri).toBe("file:///a/base.sc")
  const single = await validateStatechartSource("type X = number machine D { type X = string }")
  expect(single.ok).toBe(false)
})

test("ambiguous constructor values and patterns fail at their use, excluding bound values", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  for (const file of ["a", "b"]) {
    await parse("data Answer { No } data ctx { No } data event { No }", {
      documentUri: "file:///a/" + file + ".sc",
    })
  }
  const doc = await parse(
    `machine Main {
    context { input: unknown }
    events { Read(x: unknown) }
    actions { take(x: unknown) }
    ruleset decide -> unknown {
      | ctx.input is Answer.No => event.x
      | ctx.input is { Answer } where Answer == true => Answer
      _ => false
    }
    initial idle state idle { entry take(Answer.No) }
  }`,
    { documentUri: "file:///a/main.sc", validation: true },
  )
  const errors = doc.diagnostics?.filter((d) => d.severity === 1) ?? []
  expect(errors.map((d) => d.message)).toEqual(Array(2).fill("Ambiguous type 'Answer'."))
  expect(errors.map((d) => doc.textDocument.getText(d.range))).toEqual(["Answer.No", "Answer.No"])
})

test("workspace indexing includes hidden .sc files like the CLI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-hidden-"))
  try {
    const { WorkspaceManager, DocumentBuilder, LangiumDocuments } =
      createStatechartServices(NodeFileSystem).shared.workspace
    const main = URI.file(join(dir, "main.sc"))
    writeFileSync(main.fsPath, "machine Main { context { id: Key } }")
    writeFileSync(join(dir, ".types.sc"), "type Key = string")
    await WorkspaceManager.initializeWorkspace([{ name: "test", uri: URI.file(dir).toString() }])
    await DocumentBuilder.update([main], [])
    expect(LangiumDocuments.getDocument(main)?.diagnostics).toEqual([])
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
})
