import {
  EmptyFileSystem,
  OperationCancelled,
  TextDocument,
  URI,
  type LangiumDocument,
} from "langium"
import type { LangiumSharedServices } from "langium/lsp"
import { parseHelper } from "langium/test"
import { CancellationTokenSource, type CodeAction, type Diagnostic } from "vscode-languageserver"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"
import { StatechartCodeActions } from "../src/language/statechart-code-actions.js"

const separator = "missing-rule-arm-separator"
const legacy = "legacy-failure"

async function open(source: string, documentChanges = true, sibling?: string) {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  await shared.lsp.LanguageServer.initialize({
    processId: null,
    rootUri: null,
    capabilities: { workspace: { workspaceEdit: { documentChanges } } },
  })
  const parse = parseHelper<Model>(Statechart)
  if (sibling) await parse(sibling, { documentUri: "file:///fix/types.sc", validation: true })
  const doc = await parse(source, { documentUri: "file:///fix/current.sc", validation: true })
  async function fixes(
    diagnostic: Diagnostic,
    only?: string[],
    uri = doc.uri.toString(),
    range = diagnostic.range,
  ) {
    const result = await Statechart.lsp.CodeActionProvider!.getCodeActions(doc, {
      textDocument: { uri },
      range,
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
  for (const [i, d] of issues.entries()) {
    const [action] = await fixes(d)
    assert(action)
    const expected = [first, second]
    expected[i] = expected[i]!.replace("false", "| false")
    const fixed = apply(doc, action)
    expect(fixed).toBe(expected.join("\n"))
    const next = await open(fixed)
    const remaining = issue(next.doc, separator)
    expect(remaining.range).toEqual(issues[1 - i]!.range)
    const [last] = await next.fixes(remaining)
    assert(last)
    expect((await open(apply(next.doc, last))).doc.diagnostics).toEqual([])
  }
})

const unknown = "unknown-type"
const typo = "machine M { actions { show(x: Ticke) } }"
const ticket = "type Ticket = string"

test.each([
  ["type Msg = Record<string, (strng | null)[]>", unknown, "strng", "string"],
  ["type Msg = Optio<string>", unknown, "Optio", "Option"],
  [
    "error Timeout machine M { ruleset fail -> Timeout { _ => Timeout /* keep */ } }",
    "constructor-parentheses",
    "Timeout /*",
    "Timeout() /*",
  ],
  [
    "error Timeout machine M { ruleset late(x: Timeout) { x is Timeout => true _ => false } }",
    "pattern-parentheses",
    "Timeout =>",
    "Timeout() =>",
  ],
])("repairs only the verified token in %s", async (source, code, from, to) => {
  const { doc, fixes } = await open(source)
  const before = issue(doc, code)
  for (const data of [undefined, { suggestedType: "never" }]) {
    const actions = await fixes({ ...before, data })
    expect(actions).toHaveLength(1)
    const fixed = apply(doc, actions[0]!)
    expect(fixed).toBe(source.replace(from, to))
    expect((await open(fixed)).doc.diagnostics).toEqual([])
  }
  expect(doc.textDocument.getText()).toBe(source)
  expect(await fixes({ ...before, severity: 2 })).toEqual([])
  expect(await fixes({ ...before, message: "changed" })).toEqual([])
  expect(await fixes(before, ["source.fixAll"])).toEqual([])
})

test.each([
  [unknown, "type Local = WithoutAnyCandidate"],
  [unknown, "type Local = Optio"], // Option still needs an argument.
  [unknown, "type Token = Toke"],
  [unknown, "type Token = { next?: Toke }"], // A valid recursive field still needs author intent.
  [unknown, "type Label = Toke type Token = Label"],
  [unknown, "type Local = strng machine Incomplete { state }"],
  [unknown, "type Local = strng @"],
  [
    "pattern-parentheses",
    "error Denied(n:number) machine M { ruleset late(x: Denied) { x is Denied => true _ => false } }",
  ],
  [
    "action-arity",
    "machine M { actions { log(x:string) } initial A state A { entry log after 5s -> B } final B }",
  ],
  [
    "non-exhaustive-match",
    "machine M { actors { load: boolean } initial A state A { invoke load { onDone -> match event.output { true => B } } } final B }",
  ],
])("does not guess an edit for %s in %s", async (code, source) => {
  const { doc, fixes } = await open(source)
  expect(await fixes(issue(doc, code))).toEqual([])
})

test("a type fix must not silently bind other tokens, even if the edited model would validate", async () => {
  const source =
    "type Box = { n:number } machine M { context { box: Boz } ruleset read -> number { _ => ctx.box.n } }"
  const { doc, fixes } = await open(source)
  expect((await open(source.replace("Boz", "Box"))).doc.diagnostics).toEqual([])
  expect(await fixes(issue(doc, unknown))).toEqual([])
})

test("bind the only current module type, not a stale, duplicate or still-unindexed export", async () => {
  const { doc, fixes, workspace } = await open(typo, true, ticket)
  const types = URI.parse("file:///fix/types.sc")
  const stale = issue(doc, unknown)
  const before = await fixes(stale)
  expect(before).toHaveLength(1)
  expect(apply(doc, before[0]!)).toBe(typo.replace("Ticke", "Ticket"))
  function edit(version: number, text: string, uri = types) {
    workspace.TextDocuments.set(TextDocument.create(uri.toString(), "statechart", version, text))
  }
  const pending = fixes(stale)
  edit(2, ticket + " type Ticker = number")
  expect(await pending).toEqual([])
  expect(await fixes(stale)).toEqual([])
  await workspace.DocumentBuilder.update([types], [])
  expect(await fixes(stale)).toEqual([])
  expect(await fixes(issue(doc, unknown))).toEqual([])
  edit(3, ticket + " type Ticket = number")
  await workspace.DocumentBuilder.update([types], [])
  expect(await fixes(issue(doc, unknown))).toEqual([])
  edit(4, "type Ticker = number")
  await workspace.DocumentBuilder.update([types], [])
  expect(await fixes(stale)).toEqual([])
  const fresh = issue(doc, unknown)
  const valid = await fixes(fresh)
  expect(valid).toHaveLength(1)
  expect(apply(doc, valid[0]!)).toBe(typo.replace("Ticke", "Ticker"))
  edit(5, ticket, URI.parse("file:///other/types.sc"))
  expect(await fixes(fresh)).toHaveLength(1)
  edit(6, ticket, URI.parse("file:///fix/added.sc"))
  expect(await fixes(fresh)).toEqual([])
})

test("a recovering sibling, invalid dependency or forwarded diagnostic cannot authorize an edit", async () => {
  for (const sibling of [
    "type Ticket = Missing",
    "type Ticket = Optio",
    "type Ticket = number machine Bad { state }",
  ]) {
    const { doc, fixes } = await open(typo, true, sibling)
    expect(await fixes(issue(doc, unknown))).toEqual([])
  }
  const { doc, fixes } = await open("type Local = Ticket", true, "type Ticket = strng")
  const imported = issue(doc, unknown)
  expect(doc.textDocument.getText(imported.range)).toBe("Ticket")
  expect(await fixes(imported)).toEqual([])
})

test("an identical issue elsewhere survives at the shifted position, outside the requested range", async () => {
  const source = "type A = strng type B = strng"
  const { doc, fixes } = await open(source)
  const [first, second] = doc.diagnostics!
  assert(first && second)
  expect(await fixes(first, undefined, undefined, second.range)).toEqual([])
  const [action] = await fixes(first, undefined, undefined, {
    start: first.range.start,
    end: first.range.start,
  })
  assert(action)
  const fixed = apply(doc, action)
  expect(fixed).toBe("type A = string type B = strng")
  const current = (await open(fixed)).doc
  expect(issue(current, unknown).range.start.character).toBe(fixed.lastIndexOf("strng"))
})

test("a nullary error can gain a required argument while its pattern diagnostic is still visible", async () => {
  const source = "machine M { ruleset p(x: Timeout) { x is Timeout => true _ => false } }"
  const { doc, fixes, workspace } = await open(source, true, "error Timeout")
  const d = issue(doc, "pattern-parentheses")
  expect(await fixes(d)).toHaveLength(1)
  const uri = URI.parse("file:///fix/types.sc")
  const pending = fixes(d)
  workspace.TextDocuments.set(
    TextDocument.create(uri.toString(), "statechart", 2, "error Timeout(reason:string)"),
  )
  expect(await pending).toEqual([])
  await workspace.DocumentBuilder.update([uri], [])
  expect(await fixes(d)).toEqual([])
  expect(await fixes(issue(doc, "pattern-parentheses"))).toEqual([])
})

test("a declaration-free foreign disk file does not block a keyword migration, a pending buffer does", async () => {
  const { doc, fixes, workspace } = await open(actor, true, "not StateClause")
  const d = issue(doc, legacy)
  expect(await fixes(d)).toHaveLength(1)
  workspace.TextDocuments.set(TextDocument.create("file:///fix/types.sc", "statechart", 1, "error"))
  expect(await fixes(d)).toEqual([])
})

test("a uniquely located missing separator does not justify a new result type error", async () => {
  const { doc, fixes } = await open(ruleset('true => 1 false => "bad"'))
  const d = issue(doc, separator)
  expect(d.data?.canInsertSeparator).toBe(true)
  expect(await fixes(d)).toEqual([])
})

test("a partially validated sibling cannot certify a fix", async () => {
  const { doc, fixes, workspace } = await open("type Local = strng")
  const d = issue(doc, unknown)
  const sibling = workspace.LangiumDocumentFactory.fromString(
    ticket,
    URI.parse("file:///fix/types.sc"),
  )
  workspace.LangiumDocuments.addDocument(sibling)
  await workspace.DocumentBuilder.build([sibling], { validation: { categories: ["built-in"] } })
  expect(await fixes(d)).toEqual([])
  await workspace.DocumentBuilder.build([sibling], { validation: true })
  expect(await fixes(issue(doc, unknown))).toHaveLength(1)
})

test("serial previews reuse only a cleared workspace, overlapping requests stay isolated", async () => {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const parse = parseHelper<Model>(Statechart)
  const workspaces: LangiumSharedServices["workspace"][] = []
  const provider = new StatechartCodeActions(Statechart, () => {
    const { workspace } = createStatechartServices(EmptyFileSystem).shared
    workspaces.push(workspace)
    return workspace
  })
  const a = await parse("type Msg = strng", { documentUri: "file:///a/types.sc", validation: true })
  const b = await parse("type Msg = numbe", { documentUri: "file:///b/types.sc", validation: true })
  async function repair(doc: LangiumDocument) {
    const diagnostic = issue(doc, unknown)
    const actions = await provider.getCodeActions(doc, {
      textDocument: { uri: doc.uri.toString() },
      range: diagnostic.range,
      context: { diagnostics: [diagnostic] },
    })
    expect(actions).toHaveLength(1)
    return apply(doc, actions[0]!)
  }
  expect(await repair(a)).toBe("type Msg = string")
  expect(await repair(b)).toBe("type Msg = number")
  expect(workspaces).toHaveLength(1)
  expect(workspaces[0]!.LangiumDocuments.all.count()).toBe(0)
  expect(await Promise.all([repair(a), repair(a), repair(b)])).toEqual([
    "type Msg = string",
    "type Msg = string",
    "type Msg = number",
  ])
  expect(workspaces).toHaveLength(3)
  expect(await repair(a)).toBe("type Msg = string")
  expect(workspaces).toHaveLength(3)
  for (const w of workspaces) {
    expect(w.LangiumDocuments.all.count()).toBe(0)
    expect(w.IndexManager.allElements().count()).toBe(0)
  }

  // Cancellation halfway through a build must not cache a partial index.
  const cancel = new CancellationTokenSource()
  const diagnostic = issue(a, unknown)
  const pending = provider.getCodeActions(
    a,
    {
      textDocument: { uri: a.uri.toString() },
      range: diagnostic.range,
      context: { diagnostics: [diagnostic] },
    },
    cancel.token,
  )
  cancel.cancel()
  await expect(pending).rejects.toBe(OperationCancelled)
  cancel.dispose()
  expect(await repair(a)).toBe("type Msg = string")
  expect(workspaces).toHaveLength(4)
})
