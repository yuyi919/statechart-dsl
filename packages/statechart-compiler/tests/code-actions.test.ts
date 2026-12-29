import { EmptyFileSystem, TextDocument, type LangiumDocument } from "langium"
import { parseHelper } from "langium/test"
import type { CodeAction, Diagnostic } from "vscode-languageserver"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"

const separator = "missing-rule-arm-separator"
const legacy = "legacy-failure"

async function open(source: string, documentChanges = true) {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  await shared.lsp.LanguageServer.initialize({
    processId: null,
    rootUri: null,
    capabilities: { workspace: { workspaceEdit: { documentChanges } } },
  })
  const doc = await parseHelper<Model>(Statechart)(source, { validation: true })
  async function fixes(diagnostic: Diagnostic, only?: string[], uri = doc.uri.toString()) {
    const result = await Statechart.lsp.CodeActionProvider!.getCodeActions(doc, {
      textDocument: { uri },
      range: diagnostic.range,
      context: { diagnostics: [diagnostic], ...(only && { only }) },
    })
    return result as CodeAction[]
  }
  return { doc, fixes, workspace: shared.workspace }
}

function issue(doc: LangiumDocument, code: string) {
  const matches = doc.diagnostics?.filter((d) => d.code === code)
  expect(matches).toHaveLength(1)
  return matches![0]!
}

function apply(doc: LangiumDocument, action: CodeAction) {
  expect(action.kind).toBe("quickfix")
  const change = action.edit!.documentChanges![0]!
  assert("edits" in change)
  const text = doc.textDocument
  expect(change.textDocument).toEqual({ uri: text.uri, version: text.version })
  expect(change.edits).toHaveLength(1)
  const [edit] = change.edits
  assert(edit && "newText" in edit)
  return TextDocument.applyEdits(text, [edit])
}

const ruleset = (body: string) =>
  `machine M { context { n: number = 1 } ruleset r -> number { ${body} _ => 0 } }`

test.each([
  ["Some(_) => 1", "None => 0"],
  ["None => 0", "Some({x}) if x > 0 => x | Some(_) => -1"],
])("a missing optional-event separator before %s / %s keeps the pattern intact", async (a, b) => {
  const source = `machine M { events { A(x:number) } ruleset r(event: Option<A>) { ${a} ${b} } }`
  const { doc, fixes } = await open(source)
  const diagnostic = issue(doc, separator)
  expect(diagnostic.message).toContain("Some")
  expect(diagnostic.message).not.toContain("'_'")
  const actions = await fixes(diagnostic)
  expect(actions).toHaveLength(1)
  const fixed = apply(doc, actions[0]!)
  expect(fixed).toBe(source.replace(b, "| " + b))
  expect((await open(fixed)).doc.diagnostics).toEqual([])
})

const counted = (body: string) =>
  `machine M { events { A(x:number) } ruleset r(event: Option<A>) strategy count { ${body} } }`

test.each([
  ["Some(_) /* | */ ", "None"],
  ["None // =>\r\n  ", "Some({x}) if x > 0 | Some(_)"],
  ["Some({x}) if x > 0 ", "None"],
])("optional count diagnoses a missing separator after %s", async (prefix, next) => {
  const { doc, fixes } = await open(counted(prefix + next))
  const diagnostic = issue(doc, separator)
  expect(doc.textDocument.getText(diagnostic.range)).toBe(next.slice(0, 4))
  expect(diagnostic.message).not.toContain("=>")
  const actions = await fixes(diagnostic)
  expect(actions).toHaveLength(1)
  const fixed = apply(doc, actions[0]!)
  expect(fixed).toBe(counted(prefix + "| " + next))
  expect((await open(fixed)).doc.diagnostics).toEqual([])
})

test.each([
  "Some(_) Some(",
  "Some(_) Some",
  "Some(_) None if true",
  "Some(_) None => 1",
  "Some(_) if None",
  "Some(_) if x. Some(_)",
])("optional count does not guess at a broken boundary in %s", async (body) => {
  const { doc } = await open(counted(body))
  expect(doc.diagnostics?.some((d) => d.severity === 1)).toBe(true)
  expect(doc.diagnostics?.some((d) => d.code === separator)).toBe(false)
})

test.each([
  counted("Some({x}) /* where */ where x > 0 | None"),
  `machine M { events { A(text:string) } ruleset r(event: Option<A>) {
    Some({text}) where text == "where" => text | Some(_) => "" | None => "where"
  } }`,
  ruleset("ctx.n is number /* where */ where ctx.n > 0 => 42"),
  `machine M {
     context { s: string | null = "where" }
     initial A choice A { match ctx.s { _ where ctx.s is string => B assign { s = "where" } _ => C } }
     state B where { s: string } { after 1s -> C } final C
   }`,
  `machine M { actors { read: Option<string> } initial A
     state A { invoke read { onDone -> match event.output { Option.Some(text) where text == "where" => B _ => C } } }
     final B final C }`,
])("only migrate an obsolete pattern guard in %s", async (model) => {
  const { doc, fixes } = await open(model)
  const diagnostic = issue(doc, "legacy-pattern-where")
  const actions = await fixes(diagnostic)
  expect(actions).toHaveLength(1)
  const result = apply(doc, actions[0]!)
  expect(result).toBe(model.replace(/ where (?=ctx|text|x)/, " if "))
  expect((await open(result)).doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
})

test.each([
  ["1 // | =>\r\n  ", "false", "false"],
  ["ctx.n /* | => */ ", "-1 == ctx.n", "-"],
  ["ctx.n", "-1 == ctx.n", "-"],
  ["ctx.n ", "(ctx.n == 1)", "("],
  ["0 ", "ctx is { n } if n > 1", "ctx"],
])("a missing separator before %s %s preserves the entire condition", async (last, next, token) => {
  const source = ruleset(`true => ${last}${next} => 2`)
  const { doc, fixes } = await open(source)
  expect(doc.parseResult.parserErrors.length).toBeGreaterThan(0)
  const diagnostic = issue(doc, separator)
  expect(doc.textDocument.getText(diagnostic.range)).toBe(token)
  // Some clients do not round-trip Diagnostic.data.
  const actions = await fixes({ ...diagnostic, data: undefined }, ["quickfix"])
  expect(actions).toHaveLength(1)
  expect(actions[0]!.title).toContain("'|'")
  const fixed = apply(doc, actions[0]!)
  expect(fixed).toBe(ruleset(`true => ${last}${last.endsWith(" ") ? "" : " "}| ${next} => 2`))
  expect((await open(fixed)).doc.diagnostics).toEqual([])
  expect(doc.textDocument.getText()).toBe(source)
})

test.each([
  ruleset("true => ctx.n -1 -2 == ctx.n => 2"),
  ruleset("true => ctx.n(1) -1 == ctx.n => 2"),
  ruleset("true => 1 false => 2") + " machine Incomplete { state }",
  ruleset("true => 1 false => 2") + " @",
])("keeps the diagnostic but does not guess an edit in %s", async (source) => {
  const { doc, fixes } = await open(source)
  const diagnostic = issue(doc, separator)
  expect(await fixes(diagnostic)).toEqual([])
  expect(await fixes({ ...diagnostic, data: { canInsertSeparator: true } })).toEqual([])
})

const actor = `services { Audit }
machine M {
  actors { failure(failure: string): Promise<string> /* failure */ failure /* reason */ string requires Audit }
}`
const rule = `machine M {
  ruleset failure strategy first -> string failure /* reason */ string { _ => Result.Err("failure") }
}`

test.each([actor, rule, rule.replace(" strategy first", "")])(
  "only the old clause keyword changes in %s",
  async (source) => {
    const { doc, fixes } = await open(source)
    const diagnostic = issue(doc, legacy)
    expect(diagnostic.severity).toBe(1)
    expect(doc.textDocument.getText(diagnostic.range)).toBe("failure")
    expect(doc.textDocument.offsetAt(diagnostic.range.start)).toBe(
      source.indexOf("failure /* reason"),
    )
    const actions = await fixes(diagnostic)
    expect(actions).toHaveLength(1)
    expect(actions[0]!.title).toContain("'fails'")
    const fixed = apply(doc, actions[0]!)
    expect(fixed).toBe(source.replace("failure /* reason", "fails /* reason"))
    expect((await open(fixed)).doc.diagnostics).toEqual([])
  },
)

test.each([
  [actor, legacy, "failure /* reason", "fails /* reason"],
  [ruleset("ctx.n is number where ctx.n > 0 => 42"), "legacy-pattern-where", "where", "if"],
  [ruleset("true => 1 false => 2"), separator, "false", "| false"],
] as const)("edits only the validated, current buffer for %s", async (source, code, from, to) => {
  const { doc, fixes, workspace } = await open(source)
  const before = issue(doc, code)
  expect(await fixes(before, ["source.fixAll"])).toEqual([])
  expect(await fixes(before, undefined, "file:///other.sc")).toEqual([])
  for (const change of [
    { code: "other" },
    { source: "other" },
    { severity: 2 as const },
    { message: "unrelated" },
    { range: { start: before.range.start, end: before.range.start } },
  ]) {
    expect(await fixes({ ...before, ...change })).toEqual([])
  }
  const unsaved = "// unsaved\n" + source
  const update = (version: number, text: string) =>
    workspace.TextDocuments.set(
      TextDocument.create(doc.uri.toString(), "statechart", version, text),
    )
  update(42, unsaved)
  expect(await fixes(before)).toEqual([])
  await workspace.DocumentBuilder.update([doc.uri], [])
  expect(await fixes(before)).toEqual([])
  const current = issue(doc, code)
  const [action] = await fixes(current, ["quickfix", "refactor"])
  assert(action)
  const fixed = apply(doc, action)
  expect(fixed).toBe(unsaved.replace(from, to))
  update(43, fixed)
  await workspace.DocumentBuilder.update([doc.uri], [])
  expect(doc.diagnostics).toEqual([])
  expect(await fixes(current)).toEqual([])
})

test("older clients receive unversioned edits for the current clause", async () => {
  const { doc, fixes } = await open(actor, false)
  const [action] = await fixes(issue(doc, legacy))
  const edits = action!.edit!.changes![doc.uri.toString()]!
  expect(TextDocument.applyEdits(doc.textDocument, edits)).toBe(
    actor.replace("failure /* reason", "fails /* reason"),
  )
})

test.each([
  "machine M { actors { run: string failure",
  "machine M { ruleset check -> string failure string { _ =>",
  "machine M { ruleset r strategy sum -> number failure string { _ => 1 } }",
])("does not migrate incomplete or incompatible clauses in %s", async (source) => {
  const { doc, fixes } = await open(source)
  expect(await fixes(issue(doc, legacy))).toEqual([])
})

test("multiple missing pipes are repaired individually even when reported together", async () => {
  const first = ruleset("true => 1 false => 2")
  const second = first.replace("machine M", "machine N")
  const { doc, fixes } = await open(first + "\n" + second)
  const issues = doc.diagnostics!.filter((d) => d.code === separator)
  expect(issues).toHaveLength(2)
  const [action] = await fixes(issues[1]!)
  assert(action)
  expect(apply(doc, action)).toBe(first + "\n" + second.replace("false", "| false"))
})
