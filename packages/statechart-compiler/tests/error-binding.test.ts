import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem, TextDocument, URI, type LangiumDocument } from "langium"
import { NodeFileSystem } from "langium/node"
import { parseHelper } from "langium/test"
import type { CodeAction, Diagnostic } from "vscode-languageserver"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"

const code = "ambiguous-error-binding"

async function parse(source: string, documentChanges = true, documentUri?: string) {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  const server = await shared.lsp.LanguageServer.initialize({
    processId: null,
    rootUri: null,
    capabilities: { workspace: { workspaceEdit: { documentChanges } } },
  })
  expect(server.capabilities.codeActionProvider).toBe(true)
  const doc = await parseHelper<Model>(Statechart)(source, {
    validation: true,
    ...(documentUri && { documentUri }),
  })
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  async function fixes(diagnostic: Diagnostic, only?: string[], uri = doc.uri.toString()) {
    const result = await Statechart.lsp.CodeActionProvider!.getCodeActions(doc, {
      textDocument: { uri },
      range: diagnostic.range,
      context: { diagnostics: [diagnostic], ...(only ? { only } : {}) },
    })
    return result as CodeAction[]
  }
  return { doc, fixes }
}

function issues(doc: LangiumDocument) {
  return doc.diagnostics!.filter((d) => d.code === code)
}

function apply(doc: LangiumDocument, fix: CodeAction) {
  expect(fix.kind).toBe("quickfix")
  const change = fix.edit!.documentChanges![0]!
  assert("edits" in change)
  const text = doc.textDocument
  expect(change.textDocument).toEqual({ uri: text.uri, version: text.version })
  const edits = change.edits.map((edit) => {
    assert("newText" in edit)
    return edit
  })
  return TextDocument.applyEdits(text, edits)
}

const declarations = `
  error Timeout
  error Denied(reason: string)
  type Failure = Timeout | Denied
  type Reply = Result<string, Failure>
  machine Pay {
    events { GO(reply: Reply) }
`

test("a bare nullary error matches any payload and offers two explicit quick fixes", async () => {
  const source =
    declarations +
    `
    ruleset expired(event: GO) -> boolean {
      event.reply is Result.Err(/* cause */ Timeout) => true
      _ => false
    }
  }`
  const { doc, fixes } = await parse(source)
  const diagnostics = issues(doc)
  expect(diagnostics).toHaveLength(1)
  const d = diagnostics[0]!
  expect(d.severity).toBe(1)
  expect(doc.textDocument.getText(d.range)).toEqual("Timeout")
  expect(doc.textDocument.offsetAt(d.range.start)).toBe(source.lastIndexOf("Timeout"))
  expect(d.message).toMatch(/bind.*Timeout\(\).*_/i)
  const actions = await fixes(d, ["quickfix"])
  expect(actions).toHaveLength(2)
  expect(actions.map((a) => a.title)).toEqual([
    expect.stringContaining("Timeout()"),
    expect.stringContaining("_"),
  ])
  for (const [i, action] of actions.entries()) {
    const fixed = apply(doc, action)
    expect(fixed).toBe(source.replace("*/ Timeout", i ? "*/ _" : "*/ Timeout()"))
    expect(
      (await parse(fixed)).doc.diagnostics!.filter((d) => d.severity === 1 || d.code === code),
    ).toEqual([])
  }
  expect(await fixes(d, ["source.fixAll"])).toEqual([])
  const read = await parse(source.replace("=> true", "where Timeout is Timeout() => true"))
  expect(await read.fixes(d)).toEqual([])
})

test.each([
  "error Timeout machine M { events { GO(x: Option<number>) } facts(event: GO) { f = event.x is Option.Some(Timeout) } }",
  declarations +
    `ruleset pick(event: GO) -> Reply { _ => event.reply }
    initial Idle state Idle { on GO -> match pick(event) {
      Result.Err(Timeout) => Done Result.Ok(_) => Done
    }} final Done }`,
  declarations +
    `context { r: Reply = Result.Ok("") }
    initial Select choice Select { match ctx.r {
      Result.Err(Timeout) => Done Result.Ok(_) => Done
    }} final Done }`,
])("a quick fix cannot introduce a type or coverage error in %s", async (source) => {
  const { doc, fixes } = await parse(source)
  const actions = await fixes(issues(doc)[0]!)
  expect(actions).toHaveLength(1)
  expect(actions[0]!.title).toContain("'_'")
  const fixed = await parse(apply(doc, actions[0]!))
  expect(fixed.doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
})

test("clients without versioned edits can apply a quick fix", async () => {
  const source = declarations + "facts(event: GO) { a = event.reply is Result.Err(Timeout) } }"
  const { doc, fixes } = await parse(source, false)
  const [action] = await fixes(issues(doc)[0]!)
  const edits = action!.edit!.changes![doc.textDocument.uri]!
  expect(TextDocument.applyEdits(doc.textDocument, edits)).toBe(
    source.replace("Err(Timeout)", "Err(Timeout())"),
  )
})

test.each([true, false])(
  "quick fixes target the client's file URI (documentChanges = %s)",
  async (versioned) => {
    const uri = "file:///D:/work%20tree/order.sc"
    const source = declarations + "facts(event: GO) { a = event.reply is Result.Err(Timeout) } }"
    const { doc, fixes } = await parse(source, versioned, uri)
    // Langium normalizes the drive letter and encodes its colon on every platform.
    expect(doc.textDocument.uri).toBe("file:///d%3A/work%20tree/order.sc")
    const diagnostic = issues(doc)[0]!
    for (const other of [
      uri.replace("D:", "E:"),
      uri.replace("order.sc", "other.sc"),
      uri + "?view=2",
    ]) {
      expect(await fixes(diagnostic, ["quickfix"], other)).toEqual([])
    }
    const actions = await fixes(diagnostic, ["quickfix"], uri)
    const replacements = actions.map(({ edit }) => {
      if (!versioned) {
        expect(Object.keys(edit!.changes!)).toEqual([uri])
        return edit!.changes![uri]![0]!.newText
      }
      const change = edit!.documentChanges![0]!
      assert("edits" in change)
      expect(change.textDocument).toEqual({ uri, version: doc.textDocument.version })
      const first = change.edits[0]!
      assert("newText" in first)
      return first.newText
    })
    expect(replacements.sort()).toEqual(["Timeout()", "_"])
  },
)

test("only reads of the visible binding count in conditions and results", async () => {
  const { doc } = await parse(
    declarations +
      `
    context { other: unknown = null }
    facts(event: GO) {
      ignored = event.reply is Result.Err(error: Timeout)
      read = event.reply is Result.Err(Timeout) where Timeout is Timeout()
      hidden = event.reply is Result.Err(Timeout) where event.reply is Result.Err(Timeout) where Timeout is Denied(_)
      record = event.reply is Result.Err(Timeout) where ctx.other is { Timeout } where Timeout == true
    }
    ruleset get(event: GO) -> Failure {
      event.reply is Result.Err(Timeout) => Timeout()
      | event.reply is Result.Err(Timeout) => Timeout
      | (event.reply is Result.Err(Timeout)) and true => Timeout
      _ => Timeout()
    }
  }`,
  )
  expect(issues(doc).map((d) => d.severity)).toEqual([1, 2, 1, 2, 1, 1, 2, 1])
})

test("renaming preserves shadowed bindings, constructor calls, comments and field suffixes", async () => {
  const source = `
    error Timeout
    error boundTimeout
    machine M {
      events { GO(reply: Option<{reason:string}>, other: Option<number>) }
      ruleset decide(event: GO) -> string {
        event.reply is Option.Some(Timeout) where
          Timeout /* keep */ .reason != "" and
          (event.other is Option.Some(boundTimeout2) where boundTimeout2 > 0 and Timeout.reason != "no") and
          (event.other is Option.Some(Timeout) where Timeout > 0) and Timeout() is Timeout()
        => Timeout.reason
        _ => ""
      }
    }`
  const { doc, fixes } = await parse(source)
  expect(issues(doc).map((d) => d.severity)).toEqual([2, 2])
  const diagnostic = issues(doc)[0]!
  expect(diagnostic.message).toMatch(/rename/i)
  const actions = await fixes(diagnostic)
  expect(actions).toHaveLength(1)
  const fixed = apply(doc, actions[0]!)
  const name = fixed.match(/event.reply is Option.Some\((\w+)\)/)![1]!
  expect(["Timeout", "boundTimeout", "boundTimeout2"]).not.toContain(name)
  expect(fixed).toBe(
    source
      .replace("Some(Timeout)", "Some(" + name + ")")
      .replace("Timeout /*", name + " /*")
      .replaceAll("Timeout.reason", name + ".reason"),
  )
  expect(
    (await parse(fixed)).doc
      .diagnostics!.filter((d) => d.severity === 1 || d.code === code)
      .map((d) => d.severity),
  ).toEqual([2])
})

test.each([
  ["Done / log(Timeout)", 2],
  ["Done assign { last = Timeout }", 2],
  ["Save(Timeout)", 2],
  ["Done / log(Timeout())", 1],
  ["Done assign { last = ctx.last }", 1],
] as const)("match arm reads in %s", async (edge, severity) => {
  const { doc } = await parse(
    declarations +
      `
    context { last: Failure = Timeout() }
    actions { log(value: Failure) }
    ruleset pick(event: GO) -> Reply { _ => event.reply }
    initial Idle
    state Idle { on GO -> match pick(event) {
      Result.Err(Timeout) => ${edge}
      Result.Ok(_) => Done
    }}
    state Save(value: Failure)
    final Done
  }`,
  )
  expect(issues(doc).map((d) => d.severity)).toEqual([severity])
})

test("match fixes update nested arguments without touching action names, assignment keys or constructors", async () => {
  const source =
    declarations +
    `
    context { Timeout: Failure = Timeout() }
    actions { Timeout(value: Reply) }
    ruleset pick(event: GO) -> Reply { _ => event.reply }
    initial Idle
    state Idle { on GO -> match pick(event) {
      Result.Err(error: Timeout) => Idle assign { Timeout = Timeout } / Timeout(Result.Err(Timeout)), Timeout(Result.Err(Timeout()))
      Result.Ok(_) => Done
    }}
    final Done
  }`
  const { doc, fixes } = await parse(source)
  const actions = await fixes(issues(doc)[0]!)
  expect(actions).toHaveLength(1)
  const fixed = apply(doc, actions[0]!)
  expect(fixed).toContain(
    "Result.Err(error: boundTimeout) => Idle assign { Timeout = boundTimeout } / Timeout(Result.Err(boundTimeout)), Timeout(Result.Err(Timeout()))",
  )
  expect(
    (await parse(fixed)).doc.diagnostics!.filter((d) => d.severity === 1 || d.code === code),
  ).toEqual([])
})

test("choice target and assignment reads are renamed together", async () => {
  const source =
    declarations +
    `
    context { last: Failure = Timeout() reply: Reply = Result.Err(Timeout()) }
    initial Route
    choice Route { match ctx.reply {
      Result.Err(Timeout) => Save(Timeout) assign { last = Timeout }
      Result.Ok(_) => Done
    }}
    state Save(value: Failure)
    final Done
  }`
  const { doc, fixes } = await parse(source)
  expect(issues(doc).map((d) => d.severity)).toEqual([2])
  const fixed = apply(doc, (await fixes(issues(doc)[0]!))[0]!)
  expect(fixed).toMatch(/Result.Err\((\w+)\) => Save\(\1\) assign { last = \1 }/)
  expect(
    (await parse(fixed)).doc.diagnostics!.filter((d) => d.code === code || d.severity === 1),
  ).toEqual([])
})

test("visibility respects machine privacy, explicit patterns, arity and spelling", async () => {
  const body = `
    events { GO(x: Option<unknown>) }
    facts(event: GO) {
      a = event.x is Option.Some(timeout)
      b = event.x is Option.Some(Timeout)
      c = event.x is Option.Some(Denied)
      d = event.x is Option.Some(_)
    }`
  const { doc } = await parse(`error Denied(code:number)
    machine Local { error timeout ${body} }
    machine Other { ${body} }
  `)
  expect(issues(doc).map((d) => doc.textDocument.getText(d.range))).toEqual(["timeout"])
})

test("adding and removing a sibling export revalidates consumers even without a type reference", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-binding-"))
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }))
  const { shared, Statechart } = createStatechartServices(NodeFileSystem)
  const { DocumentBuilder, LangiumDocuments } = shared.workspace
  const main = URI.file(join(dir, "main.sc"))
  const types = URI.file(join(dir, "types.sc"))
  const nested = URI.file(join(dir, "nested", "types.sc"))
  mkdirSync(join(dir, "nested"))
  writeFileSync(nested.fsPath, "error Timeout")
  writeFileSync(
    main.fsPath,
    `machine M {
    events { GO(x: Option<unknown>) }
    facts(event: GO) { seen = event.x is Option.Some(Timeout) }
  }`,
  )
  await DocumentBuilder.update([main, nested], [])
  const doc = LangiumDocuments.getDocument(main)!
  expect(issues(doc)).toEqual([])
  writeFileSync(types.fsPath, "error Timeout")
  await DocumentBuilder.update([types], [])
  expect(issues(doc).map((d) => d.severity)).toEqual([1])
  const stale = issues(doc)[0]!
  const request = () =>
    Statechart.lsp.CodeActionProvider!.getCodeActions(doc, {
      textDocument: { uri: main.toString() },
      range: stale.range,
      context: { diagnostics: [stale] },
    })
  expect(await request()).toHaveLength(2)
  // An update can reach TextDocuments before its module is re-indexed.
  const pending = request()
  shared.workspace.TextDocuments.set(
    TextDocument.create(types.toString(), "statechart", 2, "error Changed"),
  )
  expect(await pending).toEqual([])
  expect(await request()).toEqual([])
  shared.workspace.TextDocuments.delete(types)
  writeFileSync(types.fsPath, "error Timeout(code: number)")
  await DocumentBuilder.update([types], [])
  expect(issues(doc)).toEqual([])
  expect(await request()).toEqual([])
  writeFileSync(types.fsPath, "error Timeout")
  await DocumentBuilder.update([types], [])
  expect(issues(doc).map((d) => d.severity)).toEqual([1])
  await DocumentBuilder.update([], [types])
  expect(issues(doc)).toEqual([])
})
