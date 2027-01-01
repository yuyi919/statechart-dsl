// Loaded by the VS Code Extension Development Host in a temporary directory.
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { setTimeout: delay } = require("node:timers/promises")
const vscode = require("vscode")
const { workspace, window, commands, languages, Uri } = vscode
const command = (id, ...args) => commands.executeCommand(id, ...args)
const file = (...paths) => Uri.file(path.join(__dirname, "..", ...paths))
const errors = (uri) =>
  languages.getDiagnostics(uri).filter((d) => d.severity === vscode.DiagnosticSeverity.Error)

// Cancellation can cross VS Code's RPC boundary as a plain Error.
const canceled = (error) =>
  error instanceof vscode.CancellationError ||
  (error?.name === "Canceled" && error.message === "Canceled")

async function until(check, label) {
  for (let i = 0; i < 120; i++) {
    const result = await check()
    if (result) return result
    await delay(100)
  }
  throw new Error(
    label +
      " " +
      JSON.stringify(
        languages.getDiagnostics().map(([uri, items]) => [uri.fsPath, items.map((d) => d.message)]),
      ),
  )
}

async function run() {
  const dev = process.env.SC_MODE === "development"
  const marker = process.env.SC_REPORT + ".reload"
  const reloaded = fs.existsSync(marker)
  const report = {
    version: vscode.version,
    node: process.versions.node,
    trusted: workspace.isTrusted,
    folders: workspace.workspaceFolders?.length ?? 0,
  }
  assert.equal(report.folders, dev ? 2 : 0)
  if (dev) {
    assert.equal(report.trusted, false)
    prepareSymbols()
  }
  const ext = vscode.extensions.getExtension("stateclause.stateclause")
  assert.ok(ext)
  const mapping = ext.packageJSON.contributes.semanticTokenScopes.find(
    (entry) => entry.language === "statechart",
  )
  assert.equal(mapping?.scopes.property[0], "variable.object.property.statechart")
  for (const selector of ["property.readonly", "variable.readonly", "enumMember.readonly"])
    assert.equal(mapping?.scopes[selector][0], "variable.other.constant.ts.statechart")
  assert.equal(
    ext.extensionPath.startsWith(path.join(__dirname, "..", "installed", "extensions") + path.sep),
    !dev,
  )
  const foreign = file("checkout", "foreign.sc")
  fs.writeFileSync(foreign.fsPath, "not StateClause")
  assert.equal((await workspace.openTextDocument(foreign)).languageId, "plaintext")
  const uri = file(reloaded ? "独立 目录" : "checkout", "probe.sc")
  const source = `error Declined
machine Probe {
  events { GO UPDATE(n: number) }
  context { xx: number = 1 }
  predicate positive(n: number) { n > 0 }
  guards { enabled { ctx.xx > 0 } within(cap: number) { ctx.xx <= cap } }
  facts { same = ctx.xx == 0 copy = ctx copied = facts.copy.xx == 0 valid = ctx.xx is number if ctx.xx > 0 }
  actors { fails: string fails Declined fetch: string failure Declined }
  ruleset ratio -> number {
    true => -1.25 + 2 * 3 / 4 /* 99 / 0 */
    | false => 0.5 // 88 + 1
    _ => 0
  }
  ruleset allowed(event: GO, limit: number) { ctx.xx <= limit => true _ => false }
  ruleset present(event: Option<UPDATE>) {
    Some(event) if event.n > 0 => true
    | Some(_) => false
    | None => false
  }
  ruleset visits(event: Option<GO>) strategy count { Some(_) | None }
  initial A
  state A { on GO [positive(ctx.xx) and toBe(ctx.xx, 1) and guard enabled and guard within(2) and ruleset allowed(event, 3)] -> B }
  final B
}`
  const saved = source.replace(" failure Declined", "")
  fs.writeFileSync(uri.fsPath, saved)
  const doc = await workspace.openTextDocument(uri)
  const editor = await window.showTextDocument(doc)
  assert.equal(doc.languageId, "statechart")
  const fetch = at(doc, "fetch: ^string }")
  assert.ok(await editor.edit((edit) => edit.insert(fetch.range.end, " failure Declined")))
  assert.equal(doc.getText(), source)
  const diagnostic = await until(
    () => errors(uri).find((d) => d.code === "legacy-failure"),
    "migration",
  )
  assert.equal(doc.getText(diagnostic.range), "failure")
  assert.match(diagnostic.message, /failure.*fails/)
  assert.ok(ext.isActive)
  const tokens = await command("_workbench.captureSyntaxTokens", uri)
  assert.ok(
    tokens.some((t) => t.c === "fails" && t.t.includes("keyword.control.statechart")),
    JSON.stringify(tokens).slice(0, 1500),
  )
  for (const literal of ["1.25", "0.5"]) {
    assert.ok(tokens.some((t) => t.c === literal && t.t.includes("constant.numeric.statechart")))
  }
  assert.ok(
    tokens.some((t) => t.c === "enabled" && t.t.includes("entity.name.function.statechart")),
  )
  assert.ok(
    tokens.some((t) => t.c === "Some" && t.t.includes("entity.name.type.variant.statechart")),
  )
  for (const operator of ["+", "-", "*", "/"]) {
    assert.ok(tokens.some((t) => t.c === operator && t.t.includes("keyword.operator.statechart")))
  }
  assert.ok(
    !tokens.some((t) => ["99", "88"].includes(t.c) && t.t.includes("constant.numeric.statechart")),
  )
  report.semanticTokens = await checkSemanticTokens(doc, [
    ["machine ^Probe", "class", "declaration"],
    ["predicate ^positive", "function", "declaration"],
    ["[^positive", "function"],
    ["and ^toBe", "function", "defaultLibrary"],
    ["guards { ^enabled", "function", "declaration"],
    ["guard ^within(2)", "function"],
    ["ctx.xx <= ^cap", "parameter"],
    ["event: ^GO, limit", "event"],
    ["event: ^Option<UPDATE>", "type", "defaultLibrary"],
    ["Option<^UPDATE>", "event"],
    ["^Some(event) if", "type", "defaultLibrary"],
    ["Some(^event) if", "variable", "declaration", "readonly"],
    ["if ^event.n", "variable", "readonly"],
    ["| ^None =>", "enumMember", "defaultLibrary", "readonly"],
    ["GO, ^limit: number", "parameter", "declaration"],
    ["ctx.xx <= ^limit", "parameter"],
    ["number ^if ctx.xx", "keyword"],
    ["{ ^n > 0", "parameter"],
    ["events { ^GO", "event", "declaration"],
    ["on ^GO", "event"],
    ["actors { ^fails:", "function", "declaration"],
    ["fails: string ^fails"], // The actual keyword stays with TextMate.
    ["fetch: string ^failure", "keyword", "deprecated"],
  ])
  report.fixes = [await applyQuickFix(doc, diagnostic)]
  assert.equal(doc.getText(), source.replace("failure", "fails"))
  for (const marker of ["number ^if ctx.xx", "Some(event) ^if event.n"]) {
    const guardKeyword = at(doc, marker)
    assert.ok(await editor.edit((edit) => edit.replace(guardKeyword.range, "where")))
    const oldGuard = await until(
      () => errors(uri).find((d) => d.code === "legacy-pattern-where"),
      "pattern guard migration",
    )
    assert.ok(oldGuard.range.isEqual(at(doc, marker.replace("^if", "^where")).range))
    await checkSemanticTokens(doc, [[marker.replace("^if", "^where"), "keyword", "deprecated"]])
    report.fixes.push(await applyQuickFix(doc, oldGuard))
    assert.equal(doc.getText(), source.replace("failure", "fails"))
  }

  const end = doc.positionAt(doc.getText().indexOf("/* 99"))
  const items = (await command("vscode.executeCompletionItemProvider", uri, end)).items
  assert.ok(items.some((item) => item.label === "|"))
  for (const [marker, next] of [
    ["| false", "false"],
    ["| None }", "None"],
  ]) {
    const pipe = doc.positionAt(doc.getText().indexOf(marker))
    assert.ok(
      await editor.edit((edit) => edit.delete(new vscode.Range(pipe, pipe.translate(0, 2)))),
    )
    const separator = await until(
      () => errors(uri).find((d) => d.code === "missing-rule-arm-separator"),
      "missing rule separator",
    )
    assert.equal(doc.getText(separator.range), next)
    report.fixes.push(await applyQuickFix(doc, separator))
    assert.equal(doc.getText(), source.replace("failure", "fails"))
  }
  const absent = at(doc, "| ^None =>")
  assert.ok(await editor.edit((edit) => edit.replace(absent.range, "_")))
  await until(
    () => errors(uri).some((d) => d.code === "optional-event-pattern"),
    "no silent absence",
  )
  assert.ok(await editor.edit((edit) => edit.replace(at(doc, "| ^_ => false").range, "None")))
  await until(() => !errors(uri).length, "explicit absence restored")
  const rhs = at(doc, "ctx.xx == ^0")
  assert.ok(await editor.edit((edit) => edit.replace(rhs.range, "ctx")))
  const conflict = await until(
    () => errors(uri).find((d) => d.code === "incompatible-comparison"),
    "comparison in an unsaved fact",
  )
  assert.ok(conflict.range.isEqual(at(doc, "ctx.xx == ^ctx").range))
  assert.ok(await editor.edit((edit) => edit.replace(conflict.range, "0")))
  await until(() => !errors(uri).length, "corrected comparison")
  const field = at(doc, "facts.copy.^xx")
  assert.ok(await editor.edit((edit) => edit.replace(field.range, "typo")))
  const typo = await until(
    () => errors(uri).find((d) => d.code === "unknown-fact-field"),
    "unknown field in an unsaved fact",
  )
  assert.equal(errors(uri).length, 1)
  assert.ok(typo.range.isEqual(at(doc, "facts.copy.^typo").range))
  assert.ok(await editor.edit((edit) => edit.replace(typo.range, "xx")))
  await until(() => !errors(uri).length, "corrected fact field")
  const guardField = at(doc, "ctx.^xx <= cap")
  assert.ok(await editor.edit((edit) => edit.replace(guardField.range, "badLimit")))
  const guardError = await until(
    () => errors(uri).find((d) => d.code === "unknown-guard-field"),
    "unsaved guard default",
  )
  assert.equal(doc.getText(guardError.range), "ctx.badLimit")
  assert.ok(await editor.edit((edit) => edit.replace(guardError.range, "ctx.xx")))
  await until(() => !errors(uri).length, "corrected guard default")
  assert.equal(doc.getText(), source.replace("failure", "fails"))
  report.formatting = await checkFormatting(editor)
  assert.equal(fs.readFileSync(uri.fsPath, "utf8"), saved)
  assert.ok(await doc.save())
  const pos = doc.positionAt(doc.getText().indexOf("on GO") + 3)
  const definitions = await command("vscode.executeDefinitionProvider", uri, pos)
  assert.equal(definitions.length, 1)
  assert.equal((definitions[0].targetRange ?? definitions[0].range).start.line, 2)
  report.refs = (await command("vscode.executeReferenceProvider", uri, pos)).length
  report.symbols = (await command("vscode.executeDocumentSymbolProvider", uri)).length
  report.hover = await checkHover(at(doc, "on ^GO"), "event GO")
  const predicate = at(doc, "[^positive")
  await checkHover(predicate, "predicate positive(n: number)")
  await checkHover(at(doc, "and ^toBe"), "toBe(fieldPath, literal)")
  await checkHover(at(doc, "guard ^within(2)"), "optional host override")
  await checkHover(at(doc, "^Some(event) if"), "Some(pattern)")
  await checkHover(at(doc, "| ^None =>"), "Option.None")
  await checkDefinition(at(doc, "if ^event.n"), at(doc, "Some(^event) if"))
  assert.equal((await rename(at(doc, "if ^event.n"), "update"))?.get(uri)?.length, 2)
  await checkHover(
    at(doc, "and ruleset ^allowed"),
    "ruleset allowed(event: GO, limit: number) strategy first -> boolean",
  )
  await checkDefinition(at(doc, "ctx.xx <= ^limit"), at(doc, "GO, ^limit:"))
  assert.equal((await rename(at(doc, "ctx.xx <= ^limit"), "threshold"))?.get(uri)?.length, 2)
  await checkDefinition(at(doc, "ctx.xx <= ^cap"), at(doc, "within(^cap:"))
  assert.equal((await rename(at(doc, "ctx.xx <= ^cap"), "ceiling"))?.get(uri)?.length, 2)
  await checkDefinition(predicate, at(doc, "predicate ^positive"))
  assert.equal((await rename(predicate, "aboveZero"))?.get(uri)?.length, 2)
  report.completions = (
    await command("vscode.executeCompletionItemProvider", uri, pos)
  ).items.length
  report.rename =
    (await command("vscode.executeDocumentRenameProvider", uri, pos, "START"))?.get(uri)?.length ??
    0
  assert.equal(errors(foreign).length, 0)
  const payment = await workspace.openTextDocument(file("checkout", "payment.sc"))
  const checkout = await workspace.openTextDocument(file("checkout", "checkout.sc"))
  for (const model of [payment, checkout]) {
    await until(
      async () => (await command("vscode.executeDocumentSymbolProvider", model.uri))?.length,
      "symbols",
    )
  }
  const child = at(payment, "machine ^PaymentFlow")
  const primary = at(checkout, "primary: ^PaymentFlow")
  report.childDefinitions = (
    await command("vscode.executeDefinitionProvider", checkout.uri, primary.range.start)
  ).length
  assert.equal(report.childDefinitions, 1, "PaymentFlow should resolve to payment.sc")
  report.childHover = await checkHover(
    primary,
    "machine PaymentFlow input { orderId: string } output: string",
  )
  const member = at(checkout, "primary: PaymentFlow(orderId: ctx.^orderId")
  for (const [target, label] of [
    [primary, "PaymentFlow"],
    [member, "orderId"],
  ]) {
    const position = target.range.start.translate(0, 2)
    const { items } = await command("vscode.executeCompletionItemProvider", checkout.uri, position)
    assert.ok(
      items.some((item) => item.label === label),
      "completion for " + label,
    )
  }
  await checkSymbol("CardPayment", child, primary, at(checkout, "backup: ^PaymentFlow"))
  await checkSymbol(
    "reference",
    at(payment, "input { ^orderId"),
    at(checkout, "primary: PaymentFlow(^orderId"),
    at(checkout, "backup: PaymentFlow(^orderId"),
    at(payment, "input.^orderId"),
  )
  if (!reloaded) {
    const paymentEditor = await window.showTextDocument(payment)
    assert.ok(await paymentEditor.edit((edit) => edit.replace(child.range, "Renamed")))
    await until(
      () => errors(checkout.uri).some((d) => d.message.includes("PaymentFlow")),
      "child dependency",
    )
    assert.deepEqual(
      await command("vscode.executeDefinitionProvider", checkout.uri, primary.range.start),
      [],
    )
    await command("workbench.action.revertAndCloseActiveEditor")
    await until(() => !errors(checkout.uri).length, "restore child")
    await checkDefinition(primary, child)
  }
  assert.deepEqual(errors(checkout.uri), [])
  assert.deepEqual(errors(payment.uri), [])
  await checkSymbols()
  const stage = dev ? "dev" : reloaded ? "reload" : "installed"
  report.contextualCompletion = await checkCompletions(stage)
  report.diagnostics = await checkDiagnostics(stage)
  if (dev && !reloaded) {
    await checkModule()
    report.hostContracts = await require("./host-contracts.cjs")(until, errors)
  }
  // GO appears in its declaration, a transition and both kinds of event domain.
  assert.ok(report.refs >= 4 && report.rename === 4 && report.completions > 0 && report.symbols > 0)
  if (process.platform === "linux") {
    // Only the language server forked by this test's own host is eligible.
    const server = () =>
      fs
        .readdirSync("/proc")
        .filter((entry) => /^\d+$/.test(entry))
        .filter((pid) => {
          try {
            const status = fs.readFileSync("/proc/" + pid + "/status", "utf8")
            if (Number(status.match(/^PPid:\s+(\d+)/m)?.[1]) !== process.pid) return false
            const args = fs.readFileSync("/proc/" + pid + "/cmdline", "utf8").split("\0")
            return (
              args.includes(path.join(ext.extensionPath, "dist", "server.mjs")) &&
              args.includes("--node-ipc") &&
              args.includes("--clientProcessId=" + process.pid)
            )
          } catch {
            return false
          }
        })
        .map(Number)
    assert.equal(server().length, 1)
    if (dev && !reloaded) {
      const [first] = server()
      process.kill(first, "SIGTERM")
      await until(() => server().length === 1 && server()[0] !== first, "restart server")
      await until(
        async () => (await command("vscode.executeDefinitionProvider", uri, pos))?.length === 1,
        "definition after restart",
      )
    }
    report.server = server()[0]
  }
  if (dev) report.formattedModels = await checkModelFormatting()
  if (!dev && !reloaded) {
    fs.writeFileSync(marker, JSON.stringify(report))
    // The old host can lose its RPC connection as the window reloads.
    // Only the new host can certify success with the beforeReload marker.
    try {
      await command("workbench.action.reloadWindow")
    } catch (error) {
      if (!canceled(error)) throw error
    }
    await delay(20000)
    throw new Error("Window did not reload")
  }
  if (reloaded) report.beforeReload = JSON.parse(fs.readFileSync(marker, "utf8"))
  fs.writeFileSync(process.env.SC_REPORT, JSON.stringify({ ...report, passed: true }))
}

async function format(doc) {
  return (
    (await command("vscode.executeFormatDocumentProvider", doc.uri, {
      tabSize: 2,
      insertSpaces: true,
    })) ?? []
  )
}

async function checkFormatting(editor) {
  const doc = editor.document
  const original = doc.getText()
  const replace = (value) =>
    editor.edit((edit) =>
      edit.replace(
        new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)),
        value,
      ),
    )
  const comment = "/* 📦\n  * keep */"
  const selected = "machine  M {   \nstate A\nstate   B\n}"
  assert.ok(await replace(selected))
  const rangeEdits = await command(
    "vscode.executeFormatRangeProvider",
    doc.uri,
    doc.lineAt(1).range,
    {
      tabSize: 2,
      insertSpaces: true,
    },
  )
  const selection = new vscode.WorkspaceEdit()
  selection.set(doc.uri, rangeEdits)
  assert.ok(await workspace.applyEdit(selection))
  assert.equal(doc.getText(), selected.replace("\nstate A", "\n  state A"))
  assert.ok(await replace(original.replace("GO UPDATE", "GO // wait\n" + comment + "\nUPDATE")))
  const edits = await format(doc)
  assert.ok(edits.length > 0 && doc.isDirty)
  const changes = new vscode.WorkspaceEdit()
  changes.set(doc.uri, edits)
  assert.ok(await workspace.applyEdit(changes))
  assert.ok(doc.isDirty)
  assert.ok(doc.getText().includes("    GO // wait\n    " + comment + "\n    UPDATE(n: number)"))
  assert.ok(doc.getText().includes("    Some(_)\n    | None"))
  assert.deepEqual(await format(doc), [])
  await checkDefinition(at(doc, "if ^event.n"), at(doc, "Some(^event) if"))
  assert.ok(await replace(original.slice(0, -1)))
  await until(() => errors(doc.uri).length, "incomplete document")
  assert.deepEqual(await format(doc), [])
  assert.ok(await replace(original))
  await until(() => !errors(doc.uri).length, "restore after formatting")
  return edits.length
}

async function checkModelFormatting() {
  const cwd = file("format").fsPath
  const files = fs.globSync("**/*.sc", { cwd })
  assert.ok(files.length >= 47)
  const changes = new vscode.WorkspaceEdit()
  const docs = []
  for (const name of files) {
    const doc = await workspace.openTextDocument(file("format", name))
    assert.equal(doc.languageId, "statechart")
    const edits = await format(doc)
    for (const edit of edits) assert.match(doc.getText(edit.range) + edit.newText, /^\s*$/, name)
    if (edits.length) changes.set(doc.uri, edits)
    docs.push(doc)
  }
  if (changes.size) assert.ok(await workspace.applyEdit(changes))
  for (const doc of docs) {
    assert.deepEqual(await format(doc), [], doc.fileName)
    assert.deepEqual(errors(doc.uri), [], doc.fileName)
  }
  return { total: docs.length, changed: changes.size }
}

// Mark the exact identifier, including individual segments of qualified names.
function at(doc, marker) {
  const [before, after] = marker.split("^")
  const text = doc.getText()
  const offset = text.indexOf(before + after)
  assert.ok(offset >= 0 && offset === text.lastIndexOf(before + after), marker)
  const start = doc.positionAt(offset + before.length)
  const end = start.translate(0, after.match(/^\w+/)[0].length)
  return new vscode.Location(doc.uri, new vscode.Range(start, end))
}

function key({ uri, range }) {
  return JSON.stringify([uri.fsPath, range.start, range.end])
}

async function quickFixes(doc, diagnostic, requireEdit) {
  const kind = vscode.CodeActionKind.QuickFix.value
  const version = doc.version
  function unchanged() {
    assert.equal(doc.version, version)
    assert.ok(
      errors(doc.uri).some(
        (d) =>
          d.code === diagnostic.code &&
          d.message === diagnostic.message &&
          d.range.isEqual(diagnostic.range),
      ),
      "stale " + diagnostic.code,
    )
  }
  // VS Code can cancel a provider query even for unchanged text. Retry
  // only that read. A cancellation is never evidence of an empty list.
  let retries = 0
  return until(async () => {
    unchanged()
    let actions
    try {
      actions = await command("vscode.executeCodeActionProvider", doc.uri, diagnostic.range, kind)
    } catch (error) {
      if (!canceled(error) || ++retries > 3) throw error
      return
    }
    unchanged()
    const edits = actions.filter((action) => action.kind?.value === kind && action.edit)
    return edits.length || !requireEdit ? edits : undefined
  }, "quick fix " + diagnostic.code)
}

async function applyQuickFix(doc, diagnostic, editCount = 1) {
  assert.ok(doc.isDirty)
  const fixes = await quickFixes(doc, diagnostic, true)
  assert.equal(fixes.length, 1, diagnostic.code + " " + JSON.stringify(fixes))
  const [fix] = fixes
  assert.equal(fix.edit.size, 1)
  assert.equal(fix.edit.get(doc.uri)?.length, editCount)
  assert.ok(await workspace.applyEdit(fix.edit))
  assert.ok(doc.isDirty)
  await until(() => !errors(doc.uri).length, "clear " + diagnostic.code)
  return fix.title
}

async function checkHover(location, signature) {
  const hovers = await command("vscode.executeHoverProvider", location.uri, location.range.start)
  assert.ok(
    hovers.some(
      (hover) =>
        hover.range?.isEqual(location.range) &&
        hover.contents.some((part) =>
          (typeof part === "string" ? part : part.value).includes(signature),
        ),
    ),
    key(location) + " " + JSON.stringify(hovers),
  )
  return hovers.length
}

async function checkSemanticTokens(doc, expected) {
  const legend = await command("vscode.provideDocumentSemanticTokensLegend", doc.uri)
  const result = await command("vscode.provideDocumentSemanticTokens", doc.uri)
  assert.ok(legend && result?.data.length, doc.fileName)
  const { data } = result
  assert.equal(data.length % 5, 0)
  // VS Code returns delta positions and indexes into the active provider's legend.
  const tokens = new Map()
  let line = 0
  let character = 0
  for (let i = 0; i < data.length; i += 5) {
    line += data[i]
    character = (data[i] ? 0 : character) + data[i + 1]
    const start = doc.offsetAt(new vscode.Position(line, character))
    const type = legend.tokenTypes[data[i + 3]]
    const modifiers = legend.tokenModifiers.filter((_, bit) => data[i + 4] & (1 << bit))
    // Modifiers form a bit set. Their legend order is not part of a token's meaning.
    tokens.set(start, [data[i + 2], type, ...modifiers.sort()])
  }
  for (const [marker, type, ...modifiers] of expected) {
    const { range } = at(doc, marker)
    const actual = tokens.get(doc.offsetAt(range.start))
    assert.deepEqual(
      actual,
      type ? [doc.getText(range).length, type, ...modifiers.sort()] : undefined,
      marker,
    )
  }
  return tokens.size
}

async function checkDefinition(use, declaration) {
  const result = await command("vscode.executeDefinitionProvider", use.uri, use.range.start)
  assert.equal(result.length, 1, key(use))
  const [target] = result
  const uri = target.targetUri ?? target.uri
  const range = target.targetSelectionRange ?? target.range
  assert.equal(key({ uri, range }), key(declaration), key(use))
}

const rename = (from, name) =>
  command("vscode.executeDocumentRenameProvider", from.uri, from.range.start, name)

async function checkSymbol(next, declaration, ...uses) {
  for (const use of uses) await checkDefinition(use, declaration)
  const expected = [declaration, ...uses].map(key).sort()
  for (const from of [declaration, uses[0]]) {
    const refs = await command("vscode.executeReferenceProvider", from.uri, from.range.start)
    assert.deepEqual(refs.map(key).sort(), expected, next)
    const prepared = await command("vscode.prepareRename", from.uri, from.range.start)
    assert.ok(prepared?.range.isEqual(from.range), key(from))
    const edit = await rename(from, next)
    const changes = edit.entries().flatMap(([uri, edits]) =>
      edits.map(({ range, newText }) => {
        assert.equal(newText, next)
        return key({ uri, range })
      }),
    )
    assert.deepEqual(changes.sort(), expected, next)
  }
}

function prepareSymbols() {
  const declarations = `type Ticket = { price: number, memo?: string }
newtype Code = string
error Refused(reason: string)
data Stage {
  idle
  Ready(item: { n: (number | null), note?: "data Fake { Wrong }" })
  /* Hidden */ count
}
data Payment { Paid(ticket: Ticket) Denied }
data Refund { Paid(ticket: Ticket) Denied }`
  const model = `machine Desk {
  events { SUBMIT(ticket: Ticket) }
  context { price: number = 0 }
  actions { log(n: number) }
  ruleset pick(event: SUBMIT) -> Payment {
    event.ticket.price > 0 => Payment.Paid(event.ticket)
    | _ => Payment.Denied
  }
  ruleset backup(event: SUBMIT) -> Refund { _ => Refund.Paid(event.ticket) }
  initial Start
  state Start {
    on SUBMIT -> match pick(event) {
      Payment.Paid(ticket: t) if t.price > 0 => Flow.Pending assign { price = t.price } / log(t.price)
      | _ => Accepted
    }
  }
  state Flow {
    initial Pending
    state Pending { on SUBMIT -> Done }
    final Done
  }
  final Accepted
}`
  for (const root of ["checkout", "独立 目录"]) {
    fs.mkdirSync(file(root, "symbols").fsPath)
    fs.writeFileSync(file(root, "symbols", "types.sc").fsPath, declarations)
    fs.writeFileSync(file(root, "symbols", "desk.sc").fsPath, model)
  }
}

async function checkNameHighlighting(types, desk) {
  // Capture the lexical layer independently of LSP overrides, including on reload.
  const declarations = await command("_workbench.captureSyntaxTokens", types.uri)
  const uses = await command("_workbench.captureSyntaxTokens", desk.uri)
  function expectScope(tokens, word, scope, count = 1) {
    const matches = tokens.filter((t) => t.c === word && t.t.includes(scope + ".statechart"))
    assert.equal(matches.length, count, word + " / " + scope)
    return matches[0]
  }
  const alias = expectScope(declarations, "Ticket", "entity.name.type.alias")
  expectScope(declarations, "Code", "entity.name.type.alias")
  expectScope(declarations, "Refused", "entity.name.type")
  const adt = expectScope(declarations, "Stage", "entity.name.type.enum")
  const member = expectScope(declarations, "Ready", "entity.name.type.variant")
  const field = expectScope(declarations, "memo", "variable.other.constant.ts")
  const machine = expectScope(uses, "Desk", "entity.name.type.class")
  for (const tag of ["idle", "count", "null"])
    expectScope(declarations, tag, "variable.other.constant.ts")
  expectScope(declarations, "Paid", "entity.name.type.variant", 2)
  expectScope(declarations, "Denied", "variable.other.constant.ts", 2)
  const constant = expectScope(uses, "Denied", "variable.other.constant.ts")
  for (const key of ["item", "reason"]) expectScope(declarations, key, "variable.parameter")
  for (const key of ["n", "note"]) expectScope(declarations, key, "variable.other.constant.ts")
  assert.ok(
    !declarations.some(
      (t) => ["Fake", "Wrong", "Hidden"].includes(t.c) && t.t.includes("variable."),
    ),
  )
  expectScope(uses, "Paid", "entity.name.type.variant")
  const call = expectScope(uses, "Paid", "entity.name.function", 2)
  expectScope(uses, "price", "variable.object.property", 2)
  expectScope(uses, "price", "variable.other.constant.ts", 4)
  expectScope(uses, "event", "keyword.control", 6)
  expectScope(uses, "SUBMIT", "variable.other.event", 5)
  for (const theme of ["2026-dark", "2026-light", "dark_plus", "light_plus"]) {
    for (const token of [alias, adt, member, field, machine, call, constant]) {
      assert.ok(token.r[theme] && !token.r[theme].startsWith("default:"), theme + " " + token.c)
    }
  }
}

async function checkSymbols() {
  // Force both modules into the index, with identical names and files in each root.
  async function load(root, name) {
    const uri = file(root, "symbols", name)
    const doc = await workspace.openTextDocument(uri)
    await window.showTextDocument(doc, { preview: false })
    assert.equal(doc.languageId, "statechart")
    await until(
      async () => (await command("vscode.executeDocumentSymbolProvider", uri))?.length,
      uri.fsPath,
    )
    return doc
  }
  await load("独立 目录", "types.sc")
  await load("独立 目录", "desk.sc")
  const types = await load("checkout", "types.sc")
  const desk = await load("checkout", "desk.sc")
  await checkNameHighlighting(types, desk)
  await checkSemanticTokens(types, [
    ["type ^Ticket", "type", "declaration"],
    ["^memo?:", "property", "declaration", "readonly"],
    ["data ^Stage", "enum", "declaration"],
    ["  ^idle", "enumMember", "declaration", "readonly"],
    ["^Ready(item:", "type", "declaration"],
    ["Ready(^item:", "parameter", "declaration"],
    ["*/ ^count", "enumMember", "declaration", "readonly"],
    ["number | ^null", "variable", "readonly", "defaultLibrary"],
  ])
  await checkSemanticTokens(desk, [
    ["machine ^Desk", "class", "declaration"],
    ["SUBMIT(^ticket:", "parameter", "declaration"],
    ["ruleset pick(^event:", "keyword"],
    ["ruleset pick(event: ^SUBMIT)", "event"],
    ["backup(event: ^SUBMIT)", "event"],
    ["match pick(^event)", "keyword"],
    ["^event.ticket.price", "keyword"],
    ["event.^ticket.price", "property", "readonly"],
    ["event.ticket.^price", "property", "readonly"],
    ["assign { ^price", "property"],
    ["=> ^Flow.Pending", "namespace"],
    ["=> Flow.^Pending", "namespace"],
    ["=> ^Payment.Paid", "enum"],
    ["=> Payment.^Paid", "function"],
    ["=> Payment.^Denied", "enumMember", "readonly"],
    ["Payment.^Paid(ticket:", "type"],
    ["if ^t.price", "variable", "readonly"],
    ["if t.^price", "property", "readonly"],
  ])
  await checkSymbol(
    "APPLY",
    at(desk, "events { ^SUBMIT"),
    at(desk, "pick(event: ^SUBMIT"),
    at(desk, "backup(event: ^SUBMIT"),
    at(desk, "on ^SUBMIT -> match"),
    at(desk, "on ^SUBMIT -> Done"),
  )
  const ticket = at(types, "type ^Ticket")
  const eventType = at(desk, "SUBMIT(ticket: ^Ticket")
  await checkSymbol(
    "Receipt",
    ticket,
    eventType,
    at(types, "Payment { Paid(ticket: ^Ticket"),
    at(types, "Refund { Paid(ticket: ^Ticket"),
  )
  const paid = at(types, "Payment { ^Paid")
  await checkDefinition(at(desk, "Refund.^Paid(event"), at(types, "Refund { ^Paid"))
  await checkSymbol(
    "Captured",
    paid,
    at(desk, "Payment.^Paid(event"),
    at(desk, "Payment.^Paid(ticket:"),
  )
  await checkSymbol("item", at(types, "Payment { Paid(^ticket"), at(desk, "Payment.Paid(^ticket:"))
  await checkSymbol(
    "selected",
    at(desk, "ticket: ^t)"),
    at(desk, "if ^t.price"),
    at(desk, "price = ^t.price"),
    at(desk, "log(^t.price"),
  )
  await checkSymbol(
    "amount",
    at(types, "{ ^price:"),
    at(desk, "event.ticket.^price"),
    at(desk, "if t.^price"),
    at(desk, "price = t.^price"),
    at(desk, "log(t.^price"),
  )
  const pending = at(desk, "Flow.^Pending")
  await checkSymbol("Accepted", at(desk, "state ^Pending"), pending, at(desk, "initial ^Pending"))
  // VS Code can surface a provider rejection as a rejected promise or an empty edit.
  const conflict = await rename(paid, "Denied").catch((error) => {
    assert.match(error.message, /denied|conflict|already|cannot rename|can't be renamed|no result/i)
  })
  assert.ok(!conflict?.size)

  // Apply cross-file and qualified renames to dirty buffers. The other Accepted is
  // a valid target too, so zero diagnostics alone would miss a dropped qualifier.
  assert.ok(await workspace.applyEdit(await rename(pending, "Accepted")))
  assert.ok(await workspace.applyEdit(await rename(eventType, "Receipt")))
  assert.ok(desk.isDirty && types.isDirty)
  await checkDefinition(at(desk, "Flow.^Accepted"), at(desk, "state ^Accepted"))
  await checkDefinition(at(desk, "_ => ^Accepted"), at(desk, "final ^Accepted"))
  await checkDefinition(at(desk, "SUBMIT(ticket: ^Receipt"), at(types, "type ^Receipt"))
  for (const doc of [desk, types]) {
    assert.deepEqual(errors(doc.uri), [])
    await window.showTextDocument(doc)
    await command("workbench.action.revertAndCloseActiveEditor")
  }
  await checkDefinition(eventType, ticket)
}

// Exercise the language client's conversion of ranges, severities and edits,
// including an unsaved declaration that makes a previous suggestion unsafe.
async function checkDiagnostics(stage) {
  const dir = file("checkout", "diagnostics-" + stage)
  fs.mkdirSync(dir.fsPath, { recursive: true })
  const types = Uri.joinPath(dir, "types.sc")
  const uri = Uri.joinPath(dir, "desk.sc")
  const declarations = "type Ticket = string\nerror Timeout\ndata Route { Fast Slow }"
  const saved = `machine Desk {
  events { GO }
  actions { log(id: Ticket) }
  ruleset fail -> Timeout { _ => Timeout() }
  ruleset late(x: Timeout) { x is Timeout() => true _ => false }
  ruleset pick -> Route { _ => Route.Fast }
  initial Start
  state Start { on GO -> match pick {
    Route.Fast => End / log("ok")
    | Route.Slow => End
  } }
  final End
}`
  fs.writeFileSync(types.fsPath, declarations)
  fs.writeFileSync(uri.fsPath, saved)
  const doc = await workspace.openTextDocument(uri)
  let editor = await window.showTextDocument(doc)
  const source = "// local edit\n" + saved
  const issues = []
  const fixes = []
  async function problem(from, to, code, span) {
    const range = new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length))
    assert.ok(await editor.edit((e) => e.replace(range, source.replace(from, to))))
    const issue = await until(() => errors(uri).find((d) => d.code === code), code)
    assert.equal(doc.getText(issue.range), span)
    issues.push(code)
    return issue
  }
  async function noFix(diagnostic) {
    assert.deepEqual(await quickFixes(doc, diagnostic, false), [])
  }
  await noFix(await problem('log("ok")', "log", "action-arity", "log"))
  await noFix(await problem('log("ok")', "/* 📬 */ log(7)", "action-argument-type", "7"))
  await noFix(await problem("| Route.Slow => End", "", "non-exhaustive-match", "pick"))
  const initial = await problem("id: Ticket", "id: Ticke", "unknown-type", "Ticke")
  assert.match(initial.message, /Ticket/)
  const sibling = await window.showTextDocument(await workspace.openTextDocument(types))
  assert.ok(
    await sibling.edit((e) =>
      e.insert(sibling.document.positionAt(declarations.length), "\ntype Ticker = number"),
    ),
  )
  const ambiguous = await until(
    () => errors(uri).find((d) => d.code === "unknown-type" && !d.message.includes("Ticket")),
    "ambiguous spelling",
  )
  await noFix(ambiguous)
  assert.equal(fs.readFileSync(types.fsPath, "utf8"), declarations)
  await command("workbench.action.revertAndCloseActiveEditor")
  editor = await window.showTextDocument(doc)
  const unique = await until(
    () => errors(uri).find((d) => d.code === "unknown-type" && d.message.includes("Ticket")),
    "unique spelling restored",
  )
  fixes.push(await applyQuickFix(doc, unique))
  assert.equal(doc.getText(), source)
  for (const [from, to, code] of [
    ["=> Timeout()", "=> Timeout", "constructor-parentheses"],
    ["is Timeout()", "is Timeout", "pattern-parentheses"],
  ]) {
    fixes.push(await applyQuickFix(doc, await problem(from, to, code, "Timeout")))
    assert.equal(doc.getText(), source)
  }
  const comparison = `machine Desk {
  events { GO(generation: number) }
  context { generation: number = 1 }
  initial Start
  state Start { on GO [/* 📬 */ event.generation == ctx.generation] -> End }
  final End
}`
  const code = "transition-guard-comparison"
  fixes.push(await applyQuickFix(doc, await problem(saved, comparison, code, "=="), 4))
  assert.equal(
    doc.getText(),
    source
      .replace(saved, comparison)
      .replace("initial Start", "predicate same(a: number, b: number) { a == b }\n  initial Start")
      .replace("event.generation == ctx.generation", "same(event.generation, ctx.generation)"),
  )
  await noFix(
    await problem(saved, comparison.replace("events", "guards { same } events"), code, "=="),
  )
  await command("workbench.action.revertAndCloseActiveEditor")
  assert.equal(fs.readFileSync(uri.fsPath, "utf8"), saved)
  return { issues, fixes }
}

async function checkCompletions(stage) {
  const dir = file("checkout", "suggest-" + stage)
  fs.mkdirSync(dir.fsPath, { recursive: true })
  const types = Uri.joinPath(dir, "types.sc")
  const decls = `type Parcel = Box
type Box = { destination?: Place, code: string }
type Place = { city: string, zip: number }
data Decision { Approve Wait(id: number) }`
  const uri = Uri.joinPath(dir, "client.sc")
  const source = `machine Suggest {
  input { seed: Parcel }
  context { packet: Parcel = input.seed }
  events { GO(id: number, amount: number) BACK(id: number) }
  internalEvents { TICK }
  emitted { Sent }
  actions { raise emit report(value: unknown) }
  predicate positive(n: number) { n > 0 }
  guards { ready(p: Parcel) { positive(1) } }
  facts { current = ctx.packet }
  ruleset route -> Decision { _ => Decision.Approve }
  ruleset score(event: GO | BACK) -> number {
    event.type == "GO" => event.amount
    _ => event.id
  }
  ruleset present(event: Option<GO>) { Some(event) => event.id | None => 0 }
  ruleset allowed(event: Option<TICK>, policy: Parcel) {
    Some(_) if policy.code != "" => true
    | Some(_) => false
    | None => false
  }
  initial Start
  state Start {
    on TICK [ruleset allowed(Option.Some(event), ctx.packet)] -> Start
    on GO -> match route {
      Decision.Approve => Start / emit Sent, raise TICK, report(ctx.packet.destination.city)
      | Decision.Wait(n) => Start / report(n)
    }
  }
}`
  fs.writeFileSync(types.fsPath, decls)
  fs.writeFileSync(uri.fsPath, source)
  const doc = await workspace.openTextDocument(uri)
  const editor = await window.showTextDocument(doc, { preview: false })
  const complete = async (position) => {
    const { items } = await command("vscode.executeCompletionItemProvider", uri, position)
    return new Map(
      items.map((item) => [typeof item.label === "string" ? item.label : item.label.label, item]),
    )
  }
  const field = at(doc, "ctx.packet.destination.^city").range
  const hasField = (current, absent) =>
    until(async () => {
      const result = await complete(field.start)
      return result.has(current) && result.has("zip") && !result.has(absent)
    }, "deep completion " + current)
  await hasField("city", "town")
  for (const [marker, allow, deny] of [
    ["n: number) { ^n > 0", ["n"], ["ctx", "input", "event", "facts", "count"]],
    [
      "ready(p: Parcel) { ^positive",
      ["p", "ctx", "positive"],
      ["input", "event", "facts", "collect"],
    ],
    ["=> event.^amount", ["amount", "id"], ["Sent"]],
    ["_ => event.^id", ["id", "type"], ["amount"]],
    ["Option<GO>) { ^Some", ["Some"], ["_", "None", "Option.Some"]],
    ["if policy.^code", ["code", "destination"], ["city", "id"]],
    ["on ^TICK [ruleset", ["GO", "BACK", "TICK"], ["Sent", "report"]],
    ["allowed(^Option.Some(event)", ["Option.Some"], ["ctx", "event", "facts"]],
    ["allowed(Option.Some(^event)", ["event"], ["ctx", "positive", "true"]],
    ["allowed(Option.Some(event), ^ctx.packet", ["ctx", "event", "positive"], ["input", "facts"]],
    ["Start / ^emit Sent", ["emit", "emit Sent", "raise", "raise TICK"], []],
    ["emit ^Sent", ["Sent"], ["TICK", "GO", "report"]],
    ["raise ^TICK", ["TICK"], ["Sent", "GO", "report"]],
  ]) {
    const result = await complete(at(doc, marker).range.start)
    for (const label of allow) assert.ok(result.has(label), marker + " missing " + label)
    for (const label of deny) assert.ok(!result.has(label), marker + " leaked " + label)
  }
  const branch = await complete(at(doc, "route {\n      ^Decision.Approve").range.start)
  assert.equal(branch.get("Decision.Wait")?.insertText, "Decision.Wait(_)")
  assert.ok(!branch.has("Option"))
  assert.deepEqual(errors(uri), [])
  // Keep the reader syntactically incomplete while its sibling is edited.
  assert.ok(await editor.edit((edit) => edit.delete(field)))
  await until(() => errors(uri).length, "incomplete receiver")
  await hasField("city", "town")
  const sibling = await workspace.openTextDocument(types)
  const other = await window.showTextDocument(sibling, { preview: false })
  assert.ok(await other.edit((edit) => edit.replace(at(sibling, "^city: string").range, "town")))
  assert.ok(sibling.isDirty && doc.isDirty)
  await hasField("town", "city")
  assert.equal(fs.readFileSync(types.fsPath, "utf8"), decls)
  await command("workbench.action.revertAndCloseActiveEditor")
  await hasField("city", "town")
  const active = await window.showTextDocument(doc)
  // The incomplete argument is detached from the dispatch by recovery.
  // Apply the actual edit supplied by the language client, including a typo
  // to the right of the cursor and the unclosed call at the end of the file.
  const dispatch = `machine Draft {
    events { GO(box: Parcel) }
    internalEvents { SEND(value: unknown) }
    emitted { Sent(value: unknown) }
    initial A state A { on GO / `
  for (const [prefix, typed, label] of [
    ["raise SEND(event.box.destination.", "ci", "city"],
    ["emit Sent(", "ev", "event"],
  ]) {
    const before = dispatch + prefix
    const range = new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length))
    assert.ok(await active.edit((e) => e.replace(range, before + typed + "typo")))
    const cursor = doc.positionAt(before.length + typed.length)
    const item = await until(async () => (await complete(cursor)).get(label), "dispatch " + label)
    assert.equal(item.insertText, label)
    assert.ok(
      await active.edit((e) => e.replace(item.range.replacing ?? item.range, item.insertText)),
    )
    assert.equal(doc.getText(), before + label)
  }
  await command("workbench.action.revertAndCloseActiveEditor")
  assert.equal(fs.readFileSync(uri.fsPath, "utf8"), source)
  return "city -> town -> city"
}

async function checkModule() {
  const uri = file("独立 目录", "consumer.sc")
  const types = file("独立 目录", "types.sc")
  const moved = file("checkout", "types.sc")
  fs.writeFileSync(
    uri.fsPath,
    "machine Consumer { events { GO(value: Score) } initial A state A { on GO -> A } }",
  )
  await window.showTextDocument(await workspace.openTextDocument(uri))
  const unresolved = () =>
    until(
      () => errors(uri).some((d) => d.message.includes("Unknown type 'Score'")),
      "missing Score",
    )
  const valid = () => until(() => !errors(uri).length, "resolve Score")
  await unresolved()
  await workspace.fs.writeFile(types, Buffer.from("type Score = number"))
  await valid()
  const editor = await window.showTextDocument(await workspace.openTextDocument(types))
  await editor.edit((edit) => edit.replace(new vscode.Range(0, 5, 0, 10), "Other"))
  await unresolved()
  await command("workbench.action.revertAndCloseActiveEditor")
  await valid()
  await workspace.fs.rename(types, moved)
  await unresolved()
  await workspace.fs.rename(moved, types)
  await valid()
  await workspace.fs.delete(types)
  await unresolved()
  // Closing a tab can leave the buffer cached. Changing language guarantees didClose.
  const doc = await workspace.openTextDocument(uri)
  await languages.setTextDocumentLanguage(doc, "plaintext")
  await until(() => !errors(uri).length, "closed diagnostics")
}
exports.run = async () => {
  try {
    await run()
  } catch (error) {
    fs.writeFileSync(process.env.SC_REPORT, JSON.stringify({ error: String(error.stack) }))
    throw error
  }
}

// In --extensionTestsPath mode Code exits as soon as the host stops. Use
// a separate observer extension for a real window reload of the installed VSIX.
exports.activate = () => {
  void exports
    .run()
    .catch((error) => console.error(error))
    .finally(() => command("workbench.action.quit"))
}
