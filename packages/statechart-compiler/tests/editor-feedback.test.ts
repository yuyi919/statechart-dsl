import { EmptyFileSystem, URI, OperationCancelled, type LangiumDocument } from "langium"
import { SemanticTokensDecoder } from "langium/lsp"
import { CancellationToken } from "vscode-languageserver"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices } from "../src/index.js"

async function open(source: string, sibling?: string, valid = true) {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  const workspace = shared.workspace
  if (sibling) {
    const other = workspace.LangiumDocumentFactory.fromString(
      sibling,
      URI.parse("file:///work/types.sc"),
    )
    workspace.LangiumDocuments.addDocument(other)
  }
  const doc = await parseHelper(Statechart)(source, {
    validation: true,
    documentUri: "file:///work/main.sc",
  })
  if (valid) expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const { HoverProvider, SemanticTokenProvider } = Statechart.lsp
  const textDocument = { uri: doc.textDocument.uri }
  function location(mark: string) {
    const start = source.indexOf(mark.replace("^", ""))
    assert(start >= 0 && start === source.lastIndexOf(mark.replace("^", "")), mark)
    return start + mark.indexOf("^")
  }
  async function hover(mark: string, word: string, expected: string) {
    const offset = location(mark)
    const position = doc.textDocument.positionAt(offset)
    const h = await HoverProvider!.getHoverContent(doc, { textDocument, position })
    expect(h, mark).toMatchObject({
      range: { start: position, end: doc.textDocument.positionAt(offset + word.length) },
      contents: { kind: "markdown", value: expect.stringContaining(expected) },
    })
  }
  async function highlight(range?: ReturnType<typeof lineRange>) {
    assert(SemanticTokenProvider)
    const data = range
      ? await SemanticTokenProvider.semanticHighlightRange(doc, { textDocument, range })
      : await SemanticTokenProvider.semanticHighlight(doc, { textDocument })
    const tokens = SemanticTokensDecoder.decode(data, SemanticTokenProvider.tokenTypes, doc)
    let end = 0
    for (const t of tokens) {
      assert(t.offset >= end && /^\w+$/.test(t.text), JSON.stringify(t))
      end = t.offset + t.text.length
    }
    function has(mark: string, text: string, tokenType: string, ...modifiers: string[]) {
      const offset = location(mark)
      const tokenModifiers = modifiers.reduce(
        (sum, m) => sum + SemanticTokenProvider!.tokenModifiers[m]!,
        0,
      )
      expect(
        tokens.find((t) => t.offset === offset),
        mark,
      ).toEqual({ offset, text, tokenType, tokenModifiers })
    }
    return { tokens, has }
  }
  return { doc, hover, highlight, HoverProvider, SemanticTokenProvider, textDocument, workspace }
}

function lineRange(doc: LangiumDocument, n: number) {
  return { start: { line: n, character: 0 }, end: { line: n + 1, character: 0 } }
}

const order = `machine Checkout {
  input { order: Order id: string }
  context { id: string = input.id order: Order = input.order }
  events { GO RETRY }
  internalEvents { NEXT }
  emitted { DONE }
  actions { record(n: number) requires Audit }
  guards { ready }
  delays { wait }
  actors { load: Promise<string> fails Timeout requires Audit }
  facts { cost = ctx.order.amount }
  ruleset ready -> boolean { facts.cost > 0 => true | _ => false }
  initial Flow
  state Flow {
    initial Pending
    state Pending {
      on GO | RETRY [ready and ruleset ready] -> Flow.Pending / raise NEXT
      on NEXT -> Pay / record(ctx.order.amount), emit DONE
      after wait -> End
    }
  }
  state Pay {
    invoke child: Worker(id: ctx.id) { onDone -> End }
  }
  final End
}`

const sibling = `type Order = { amount: number, memo?: string }
error Timeout
services { Audit }
machine Worker { input { id: string } output: string initial S final S output "yes" }`

test("tokens use declaration identity, dotted ranges, mixed guards and event namespaces", async () => {
  const { highlight, doc } = await open(order, sibling)
  const { has, tokens } = await highlight()
  has("machine ^Checkout", "Checkout", "class", "declaration")
  has("child: ^Worker", "Worker", "class")
  has("Worker(^id", "id", "parameter")
  has("state ^Flow", "Flow", "namespace", "declaration")
  has("initial ^Flow", "Flow", "namespace")
  has("-> ^Flow.Pending", "Flow", "namespace")
  has("-> Flow.^Pending", "Pending", "namespace")
  has("events { ^GO", "GO", "event", "declaration")
  has("on ^GO |", "GO", "event")
  has("GO | ^RETRY", "RETRY", "event")
  has("raise ^NEXT", "NEXT", "event")
  has("emit ^DONE", "DONE", "event")
  has("load: ^Promise", "Promise", "type", "defaultLibrary")
  has("fails ^Timeout", "Timeout", "type")
  has("number) requires ^Audit", "Audit", "interface")
  has("after ^wait", "wait", "property", "readonly")
  has("facts { ^cost", "cost", "property", "declaration", "readonly")
  has("boolean { ^facts.cost", "facts", "variable", "readonly")
  has("facts.^cost", "cost", "property", "readonly")
  has("[^ready and", "ready", "function")
  has("and ruleset ^ready", "ready", "function")
  has("/ ^record", "record", "function")
  has("record(^ctx.", "ctx", "variable", "readonly")
  has("record(ctx.^order", "order", "property")
  has("record(ctx.order.^amount", "amount", "property")
  const line = doc.textDocument.positionAt(order.indexOf("on NEXT")).line
  expect((await highlight(lineRange(doc, line))).tokens).toEqual(
    tokens.filter((t) => doc.textDocument.positionAt(t.offset).line === line),
  )
})

test("hover reuses the resolved declaration across files and returns only the selected segment", async () => {
  const { hover, doc, HoverProvider, textDocument } = await open(order, sibling)
  await hover("child: ^Worker", "Worker", "machine Worker")
  await hover("Worker(^id", "id", "id: string")
  await hover("-> Flow.^Pending", "Pending", "state Pending")
  await hover("on ^GO", "GO", "event GO")
  await hover("order: ^Order =", "Order", "type Order = { amount: number, memo?: string }")
  await hover("record(ctx.order.^amount", "amount", "amount: number")
  await hover("fails ^Timeout", "Timeout", "error Timeout")
  await hover("number) requires ^Audit", "Audit", "service Audit")
  await hover("actors { ^load", "load", "load: Promise<string> fails Timeout requires Audit")
  await hover("[^ready and", "ready", "guard ready")
  await hover("and ruleset ^ready", "ready", "ruleset ready strategy first -> boolean")
  const position = doc.textDocument.positionAt(order.indexOf(".Pending"))
  expect(await HoverProvider!.getHoverContent(doc, { textDocument, position })).toBeUndefined()
})

test("contextual words take the role of their slot, including legacy failure", async () => {
  const code = `/** Current mode. */
data Tone { first(value: number) max }
error Timeout
machine count {
  context { sum: Tone = Tone.max }
  events { input(n: number) }
  guards { failure }
  actors { fetch: Promise<string> failure Timeout }
  ruleset collect -> Option<number> {
    ctx.sum is Tone.first(value: count) where count > 0 => Option.Some(count)
    | _ => Option.None
  }
  initial choice
  state choice { on input [failure] -> End assign { sum = Tone.first(event.n) } }
  final End
}`
  const { hover, highlight } = await open(code, undefined, false)
  const { has } = await highlight()
  has("data ^Tone", "Tone", "enum", "declaration")
  has("Tone { ^first", "first", "enumMember", "declaration")
  has("machine ^count", "count", "class", "declaration")
  has("context { ^sum", "sum", "property", "declaration")
  has("sum: ^Tone", "Tone", "enum")
  has("Tone.^max", "max", "enumMember")
  has("guards { ^failure", "failure", "function", "declaration")
  has("[^failure]", "failure", "function")
  has("string> ^failure", "failure", "keyword", "deprecated")
  has("is ^Tone", "Tone", "enum")
  has("is Tone.^first", "first", "enumMember")
  has("Tone.first(^value", "value", "property")
  has("value: ^count", "count", "variable", "declaration")
  has("where ^count", "count", "variable")
  has("=> ^Option.Some", "Option", "type", "defaultLibrary")
  has("Option.^Some", "Some", "enumMember", "defaultLibrary")
  has("Some(^count", "count", "variable")
  has("initial ^choice", "choice", "namespace")
  has("on ^input", "input", "event")
  has("assign { ^sum", "sum", "property")
  has("first(^event.", "event", "variable", "readonly")
  await hover("is Tone.^first", "first", "Tone.first(value: number)")
  await hover("sum: ^Tone", "Tone", "Current mode.")
  await hover("Tone.^max", "max", "Tone.max")
})

test("payload fields keep their role from declaration through reads and named patterns", async () => {
  const { highlight } = await open(`
    type Item = { price: number, memo?: string }
    error Refused(reason: string)
    data Stage { empty Ready(item: Item) count }
    machine Desk {
      context { stage: Stage = Stage.empty }
      events { SHOW(pick: Stage) }
      actions { display(text: string) }
      ruleset selected -> Stage { _ => event.pick }
      initial Open
      state Open {
        on SHOW -> match selected {
          Stage.Ready(item: row) where row.price > 0 => Done assign { stage = Stage.count }
          _ => Open
        }
      }
      final Done
    }`)
  const { has } = await highlight()
  has("type ^Item", "Item", "type", "declaration")
  has("^memo?:", "memo", "property", "declaration")
  has("Refused(^reason", "reason", "property", "declaration")
  has("data ^Stage", "Stage", "enum", "declaration")
  has("{ ^empty", "empty", "enumMember", "declaration")
  has("^Ready(item: Item)", "Ready", "enumMember", "declaration")
  has("Item) ^count", "count", "enumMember", "declaration")
  has("Ready(^item: Item)", "item", "property", "declaration")
  has("machine ^Desk", "Desk", "class", "declaration")
  has("SHOW(^pick", "pick", "property", "declaration")
  has("display(^text", "text", "parameter", "declaration")
  has("event.^pick", "pick", "property")
  has("Stage.Ready(^item", "item", "property")
  has("row.^price", "price", "property")
  has("Stage.^count", "count", "enumMember")
})

test("groups, path tails and parameter fields use exact UTF-16 ranges", async () => {
  const { highlight, hover } = await open(
    `data Currency { Euro(amount: number) }
machine Pay {
  input { money: Currency ok: boolean }
  context { amount: number = input /*😀*/ . money.amount ok: boolean = input.ok }
  events { GO }
  initial Open
  state Open where { amount: number ok: boolean } {
    on GO -> Work.Left.Idle
    after 500ms -> End
  }
  parallel Work {
    region Left { initial Idle state Idle }
    region Right { initial Idle state Idle }
  }
  final End
}`.replaceAll("\n", "\r\n"),
  )
  const { has, tokens } = await highlight()
  has(". ^money.amount", "money", "parameter")
  has("money.^amount", "amount", "property")
  has("region ^Left", "Left", "namespace", "declaration")
  has("Work.^Left", "Left", "namespace")
  has("Work.Left.^Idle", "Idle", "namespace")
  expect(tokens.map((t) => t.text)).not.toContain("500ms")
  await hover("machine ^Pay", "Pay", "input { money: Currency ok: boolean }")
  await hover("state ^Open", "Open", "where { amount: number ok: boolean }")
})

test("a partial buffer still highlights known identifiers and hovers intact declarations", async () => {
  for (const ending of ["on E -> ", "on E @", "invoke load { onDone -> match event."]) {
    const { highlight, hover } = await open(
      "machine M { events { E } initial A state A { " + ending,
      undefined,
      false,
    )
    const { has } = await highlight()
    has("initial ^A", "A", "namespace")
    if (ending.endsWith(".")) has("match ^event", "event", "variable", "readonly")
    await hover("events { ^E", "E", "event E")
  }
  const { highlight } = await open("machine M { initial C choice C { match ctx.", undefined, false)
  const choice = await highlight()
  choice.has("match ^ctx", "ctx", "variable", "readonly")
  const partial = await open(order.slice(0, order.indexOf("on NEXT")), sibling, false)
  const { has } = await partial.highlight()
  has("input.^id", "id", "parameter")
  has("facts.^cost", "cost", "property", "readonly")
})

test("overlapping full/range reads and cancellation cannot contaminate another token buffer", async () => {
  const {
    doc,
    workspace,
    SemanticTokenProvider: provider,
    textDocument,
  } = await open(order, sibling)
  assert(provider)
  const other = workspace.LangiumDocuments.getDocument(URI.parse("file:///work/types.sc"))!
  const full = async () => (await provider.semanticHighlight(doc, { textDocument })).data
  const range = async () =>
    (await provider.semanticHighlightRange(doc, { textDocument, range: lineRange(doc, 2) })).data
  const types = async () =>
    (await provider.semanticHighlight(other, { textDocument: { uri: other.textDocument.uri } }))
      .data
  const expected = [await full(), await types(), await range()]
  expect(await Promise.all([full(), types(), range()])).toEqual(expected)
  let checks = 0
  const cancel = {
    get isCancellationRequested() {
      return ++checks > 10
    },
    onCancellationRequested: CancellationToken.None.onCancellationRequested,
  }
  await expect(provider.semanticHighlight(doc, { textDocument }, cancel)).rejects.toBe(
    OperationCancelled,
  )
  expect(await full()).toEqual(expected[0])
})

test("record shorthands, binding shadows and nominal constructors stay distinct", async () => {
  const { highlight, hover } = await open(`type Offer = { memo?: string }
error Timeout
machine Review {
  input { offer: Offer }
  context { offer: Offer = input.offer reason: Timeout = Timeout() }
  ruleset label -> string {
    ctx.offer is { memo } where memo is string => memo
    | _ => ""
  }
  ruleset unwrap -> string {
    Option.Some("ok") is Option.Some(ctx) => ctx
    | _ => ""
  }
  initial Idle state Idle
}`)
  const { has } = await highlight()
  has("Offer = { ^memo", "memo", "property", "declaration")
  has("is { ^memo", "memo", "variable", "declaration")
  has("memo is ^string", "string", "type", "defaultLibrary")
  has("=> ^memo", "memo", "variable")
  has("Some(^ctx)", "ctx", "variable", "declaration")
  has("=> ^ctx", "ctx", "variable")
  has("error ^Timeout", "Timeout", "type", "declaration")
  has("= ^Timeout()", "Timeout", "enumMember")
  await hover("Offer = { ^memo", "memo", "memo?: string")
})

test("hover fences quoted type literals, including long sequences of backticks", async () => {
  const { hover } = await open('type Label = "````' + "a`".repeat(130000) + '"')
  await hover("type ^Label", "Label", '`````statechart\ntype Label = "````')
})
