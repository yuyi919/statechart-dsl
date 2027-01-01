import { EmptyFileSystem, TextDocument, URI } from "langium"
import { parseHelper } from "langium/test"
import type { CodeAction, Diagnostic } from "vscode-languageserver"
import { assert, expect, test } from "vite-plus/test"
import { createActor } from "xstate"
import { createStatechartServices, loadLiveMachine, type Model } from "../../src/index.js"
import { changedSpans, preservesBindings } from "../../src/language/editor-preview.js"

const comparison = "transition-guard-comparison"
const expression = "event.generation == ctx.generation"
const source = `machine Gate {
  context { generation: number = 1 }
  events { OPEN(generation: number) SKIP }
  guards { online }
  predicate valid(n: number) { n > 0 }
  ruleset allowed -> boolean { _ => true } // same policy
  initial Locked
  state Locked {
    on OPEN [event.generation == ctx.generation] -> Open
    on SKIP [guard online and ruleset allowed] -> Open
  }
  final Open
}`

async function open(input: string, sibling?: string) {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  const parse = parseHelper<Model>(Statechart)
  if (sibling) await parse(sibling, { documentUri: "file:///fix/types.sc", validation: true })
  const doc = await parse(input, { documentUri: "file:///fix/gate.sc", validation: true })
  const diagnostic = doc.diagnostics?.find((d) => d.code === comparison)
  assert(diagnostic, JSON.stringify(doc.diagnostics))
  const issue = diagnostic
  async function fixes(diagnostic: Diagnostic = issue) {
    return (await Statechart.lsp.CodeActionProvider!.getCodeActions(doc, {
      textDocument: { uri: doc.uri.toString() },
      range: diagnostic.range,
      context: { diagnostics: [diagnostic], only: ["quickfix"] },
    })) as CodeAction[]
  }
  async function apply() {
    const actions = await fixes({ ...issue, data: { name: "untrusted" } })
    expect(actions).toHaveLength(1)
    const [action] = actions
    expect(action?.kind).toBe("quickfix")
    expect(action?.title).toContain("predicate")
    const changes = action?.edit?.documentChanges
    expect(changes).toHaveLength(1)
    const change = changes?.[0]
    assert(change && "edits" in change && change.edits.every((e) => "newText" in e))
    const text = doc.textDocument
    expect(change.textDocument).toEqual({ uri: text.uri, version: text.version })
    const fixed = TextDocument.applyEdits(text, change.edits)
    expect(text.getText()).toBe(input)
    shared.workspace.TextDocuments.set(
      TextDocument.create(text.uri, "statechart", text.version + 1, fixed),
    )
    await shared.workspace.DocumentBuilder.update([doc.uri], [])
    expect(doc.parseResult.lexerErrors).toEqual([])
    expect(doc.parseResult.parserErrors).toEqual([])
    expect(doc.diagnostics).toEqual([])
    expect(await fixes()).toEqual([])
    return fixed
  }
  return {
    doc,
    issue,
    fixes,
    apply,
    workspace: shared.workspace,
    locator: Statechart.workspace.AstNodeLocator,
  }
}

test("extracting a comparison preserves declarations, comments and explicit argument order", async () => {
  const input = source
    .replaceAll("\n", "\r\n")
    .replace(
      expression,
      "/* 📬 */ event.generation /* left */ == /* right */ ctx.generation // keep\r\n    ",
    )
  const { doc, issue, apply } = await open(input)
  expect(doc.textDocument.getText(issue.range)).toBe("==")
  expect(issue.severity).toBe(1)
  const fixed = await apply()
  expect(fixed).toBe(
    input
      .replace(
        "initial Locked",
        "predicate same(a: number, b: number) { a == b }\r\n  initial Locked",
      )
      .replace(
        "event.generation /* left */ == /* right */ ctx.generation",
        "same(event.generation /* left */, /* right */ ctx.generation)",
      ),
  )
  const loaded = await loadLiveMachine(fixed, { guards: { online: () => true } })
  assert(loaded.ok)
  const actor = createActor(loaded.machine).start()
  try {
    actor.send({ type: "OPEN", generation: 2 })
    expect(actor.getSnapshot().value).toBe("Locked")
    actor.send({ type: "OPEN", generation: 1 })
    expect(actor.getSnapshot().value).toBe("Open")
  } finally {
    actor.stop()
  }
})

test("leaves comments attached to initial and keeps a line break before the comparison", async () => {
  const input = source
    .replace("initial Locked", "// entry\n  /* startup */ initial Locked")
    .replace(expression, "event.generation // event first\n      == ctx.generation")
  const { apply } = await open(input)
  expect(await apply()).toBe(
    input
      .replace("// entry", "predicate same(a: number, b: number) { a == b }\n  // entry")
      .replace(
        "event.generation // event first\n      == ctx.generation",
        "same(event.generation // event first\n      , ctx.generation)",
      ),
  )
})

test.each([
  ["==", "number", "same"],
  ["!=", "boolean", "different"],
  ["<", "string", "lessThan"],
  ["<=", "number", "atMost"],
  [">", "number", "greaterThan"],
  [">=", "number", "atLeast"],
])("keeps the left operand first for %s (%s)", async (op, type, name) => {
  const input = `machine Other { predicate same(x: number) { x == 1 } }
machine Gate { events { GO(amount: ${type}) } context { limit: ${type} } initial A
  state A { on GO [ctx.limit${op}event.amount] -> B } final B }`
  const { apply } = await open(input)
  expect(await apply()).toBe(
    input
      .replace("initial A", `predicate ${name}(a: ${type}, b: ${type}) { a ${op} b } initial A`)
      .replace(`ctx.limit${op}event.amount`, `${name}(ctx.limit, event.amount)`),
  )
})

test.each([
  source.replace("on OPEN", "on OPEN | SKIP"),
  source.replace("guard online and ruleset allowed", expression),
  source
    .replace("==", "<")
    .replace("number = 1", "boolean = false")
    .replace("OPEN(generation: number)", "OPEN(generation: boolean)"),
  "type Generation = number " +
    source
      .replace("number = 1", "Generation = 1")
      .replace("OPEN(generation: number)", "OPEN(generation: Generation)"),
  source.replace("on OPEN", "after 5s"),
  source.replace("on OPEN", "on UNKNOWN"),
  source.replace(expression, "event.missing == ctx.generation"),
  source.replace(expression, "event.generation == ctx.missing"),
  source.replace(expression, "event.generation == event.generation"),
  source.replace(expression, "event.generation == ctx.generation.n"),
  source.replace(expression, "event.generation == 1"),
  source.replace(expression, expression + " + 1"),
  source.replace(expression, expression + " != event.generation"),
  source.replace(expression, expression + " and guard online"),
  source.replace(expression, "ruleset allowed or " + expression),
  source.replace(expression, "not " + expression),
  source.replace(expression, "event.generation =="),
  source.replace(expression, "event.generation == ctx."),
  source.slice(0, -1),
  source + " @",
  source.replace("-> Open", "-> Missing"),
  source.replace("guards { online }", "guards { same online }"),
  source.replace("predicate valid", "predicate same"),
  source.replace("ruleset allowed ->", "ruleset same -> boolean { _ => true } ruleset allowed ->"),
  source.replace("guard online", "same(ctx.generation, ctx.generation)"),
  source.replace("OPEN(generation: number)", "OPEN(generation: number, generation: number)"),
  source.replace("SKIP }", "SKIP OPEN(generation: number) }"),
  source.replace("number = 1", "number = 1 generation: number = 2"),
  source.replace("OPEN(generation: number)", "OPEN(generation: string)"),
  ...["any", "unknown", "number | null", "number[]", "{ n: number }"].map((type) =>
    source
      .replace("number = 1", type)
      .replace("OPEN(generation: number)", `OPEN(generation: ${type})`),
  ),
])("withholds unsafe comparison extraction (#%#)", async (input) => {
  const { fixes } = await open(input)
  expect(await fixes(), input).toEqual([])
})

test("a stale request or a newly visible constructor blocks the fix", async () => {
  const { issue, fixes, workspace } = await open(source, "error Other")
  expect(await fixes({ ...issue, message: "stale" })).toEqual([])
  expect(await fixes()).toHaveLength(1)
  const pending = fixes()
  const uri = URI.parse("file:///fix/types.sc")
  workspace.TextDocuments.set(TextDocument.create(uri.toString(), "statechart", 2, "error same"))
  expect(await pending).toEqual([])
  expect(await fixes()).toEqual([])
  await workspace.DocumentBuilder.update([uri], [])
  expect(await fixes()).toEqual([])
})

test("a recovery preview cannot erase a parsed token, even if the result would validate", async () => {
  const { doc, locator } = await open(source)
  const start = source.indexOf(expression)
  const range = {
    start: doc.textDocument.positionAt(start),
    end: doc.textDocument.positionAt(start + expression.length),
  }
  const edits = [{ range, newText: "valid(event.generation)" }]
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const copy = await parseHelper<Model>(Statechart)(
    TextDocument.applyEdits(doc.textDocument, edits),
    {
      documentUri: doc.uri.toString(),
      validation: true,
    },
  )
  expect(copy.diagnostics).toEqual([])
  expect(preservesBindings(locator, doc, copy, changedSpans(doc.textDocument, edits))).toBe(false)
})
