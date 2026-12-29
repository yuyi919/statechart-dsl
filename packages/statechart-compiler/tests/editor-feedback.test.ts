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
      on GO | RETRY [guard ready and ruleset ready] -> Flow.Pending / raise NEXT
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
  has("boolean { ^facts.cost", "facts", "keyword")
  has("facts.^cost", "cost", "property", "readonly")
  has("[guard ^ready and", "ready", "function")
  has("and ruleset ^ready", "ready", "function")
  has("/ ^record", "record", "function")
  has("record(^ctx.", "ctx", "keyword")
  has("record(ctx.^order", "order", "property")
  has("record(ctx.order.^amount", "amount", "property", "readonly")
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
  await hover("[guard ^ready and", "ready", "guard ready")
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
    ctx.sum is Tone.first(value: count) if count > 0 => Option.Some(count)
    | _ => Option.None
  }
  initial choice
  state choice { on input [guard failure] -> End assign { sum = Tone.first(event.n) } }
  final End
}`
  const { hover, highlight } = await open(code, undefined, false)
  const { has } = await highlight()
  has("data ^Tone", "Tone", "enum", "declaration")
  has("Tone { ^first", "first", "type", "declaration")
  has("machine ^count", "count", "class", "declaration")
  has("context { ^sum", "sum", "property", "declaration")
  has("sum: ^Tone", "Tone", "enum")
  has("Tone.^max", "max", "enumMember", "readonly")
  has("guards { ^failure", "failure", "function", "declaration")
  has("[guard ^failure]", "failure", "function")
  has("string> ^failure", "failure", "keyword", "deprecated")
  has("count) ^if count", "if", "keyword")
  has("is ^Tone", "Tone", "enum")
  has("is Tone.^first", "first", "type")
  has("Tone.first(^value", "value", "property", "readonly")
  has("value: ^count", "count", "variable", "declaration", "readonly")
  has("if ^count", "count", "variable", "readonly")
  has("=> ^Option.Some", "Option", "type", "defaultLibrary")
  has("Option.^Some", "Some", "function", "defaultLibrary")
  has("Some(^count", "count", "variable", "readonly")
  has("initial ^choice", "choice", "namespace")
  has("on ^input", "input", "event")
  has("assign { ^sum", "sum", "property")
  has("first(^event.", "event", "keyword")
  await hover("is Tone.^first", "first", "Tone.first(value: number)")
  await hover("sum: ^Tone", "Tone", "Current mode.")
  await hover("Tone.^max", "max", "Tone.max")
})

test("payload parameters become readonly fields when read or destructured", async () => {
  const { highlight } = await open(`
    type Item = { price: number, memo?: string }
    error Refused(reason: string)
    data Stage { empty Ready(item: Item) count }
    machine Desk {
      context { stage: Stage = Stage.empty }
      events { SHOW(pick: Stage) }
      actions { display(text: string) }
      ruleset selected(event: SHOW) -> Stage { _ => event.pick }
      initial Open
      state Open {
        on SHOW -> match selected(event) {
          Stage.Ready(item: row) if row.price > 0 => Done assign { stage = Stage.count }
          _ => Open
        }
      }
      final Done
    }`)
  const { has } = await highlight()
  has("type ^Item", "Item", "type", "declaration")
  has("^memo?:", "memo", "property", "declaration", "readonly")
  has("Refused(^reason", "reason", "parameter", "declaration")
  has("data ^Stage", "Stage", "enum", "declaration")
  has("{ ^empty", "empty", "enumMember", "declaration", "readonly")
  has("^Ready(item: Item)", "Ready", "type", "declaration")
  has("Item) ^count", "count", "enumMember", "declaration", "readonly")
  has("Ready(^item: Item)", "item", "parameter", "declaration")
  has("machine ^Desk", "Desk", "class", "declaration")
  has("SHOW(^pick", "pick", "parameter", "declaration")
  has("display(^text", "text", "parameter", "declaration")
  has("event.^pick", "pick", "property", "readonly")
  has("Stage.Ready(^item", "item", "property", "readonly")
  has("row.^price", "price", "property", "readonly")
  has("Stage.^count", "count", "enumMember", "readonly")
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
  has("money.^amount", "amount", "property", "readonly")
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
    if (ending.endsWith(".")) has("match ^event", "event", "keyword")
    await hover("events { ^E", "E", "event E")
  }
  const { highlight } = await open("machine M { initial C choice C { match ctx.", undefined, false)
  const choice = await highlight()
  choice.has("match ^ctx", "ctx", "keyword")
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
    ctx.offer is { memo } if memo is string => memo
    | _ => ""
  }
  ruleset unwrap -> string {
    Option.Some("ok") is Option.Some(ctx) => ctx
    | _ => ""
  }
  initial Idle state Idle
}`)
  const { has } = await highlight()
  has("Offer = { ^memo", "memo", "property", "declaration", "readonly")
  has("is { ^memo", "memo", "variable", "declaration", "readonly")
  has("memo is ^string", "string", "type", "defaultLibrary")
  has("=> ^memo", "memo", "variable", "readonly")
  has("Some(^ctx)", "ctx", "variable", "declaration", "readonly")
  has("=> ^ctx", "ctx", "variable", "readonly")
  has("error ^Timeout", "Timeout", "type", "declaration")
  has("= ^Timeout()", "Timeout", "function")
  await hover("Offer = { ^memo", "memo", "memo?: string")
})

test("value constructors, type patterns and binds keep separate roles even with the same spelling", async () => {
  const { highlight } = await open(`newtype Id = number
error Timeout
data stage { open ready(n: Id) }
machine Bot {
  input { init: stage }
  context { slot: stage = input.init }
  events { GO(n: Id) }
  internalEvents { NEXT(count: number) }
  emitted { DONE(msg: string) }
  guards { ok(key: Id) }
  actors { check(code: Id): Promise<string> }
  ruleset choose -> stage {
    ctx.slot is stage.ready(Id(ctx)) if ctx > 0 => stage.ready(Id(ctx))
    | _ => stage.open
  }
  ruleset result -> Option<number> {
    Option.None is Option.None => Option.Some(0)
    | _ => Option.None
  }
  ruleset reset -> boolean { Timeout() is Timeout() => true | _ => false }
  initial Start
  state Start { on GO [guard ok(event.n)] -> Running(event.n) }
  state Running(id: Id) {
    invoke check(input.id) { onDone -> Done }
  }
  final Done
}`)
  const { has } = await highlight()
  has("input { ^init", "init", "parameter", "declaration")
  has("= ^input.init", "input", "keyword")
  has("= input.^init", "init", "parameter")
  has("GO(^n", "n", "parameter", "declaration")
  has("NEXT(^count", "count", "parameter", "declaration")
  has("DONE(^msg", "msg", "parameter", "declaration")
  has("ok(^key", "key", "parameter", "declaration")
  has("check(^code", "code", "parameter", "declaration")
  has("Running(^id", "id", "parameter", "declaration")
  has("check(input.^id", "id", "parameter")
  has("is stage.^ready", "ready", "type")
  has("is stage.ready(^Id", "Id", "type")
  has("if ^ctx", "ctx", "variable", "readonly")
  has("=> stage.^ready", "ready", "function")
  has("=> stage.ready(^Id", "Id", "function")
  has("=> stage.^open", "open", "enumMember", "readonly")
  has("Option.^None is", "None", "enumMember", "readonly", "defaultLibrary")
  has("is Option.^None", "None", "enumMember", "readonly", "defaultLibrary")
  has("^Timeout() is", "Timeout", "function")
  has("is ^Timeout()", "Timeout", "type")
})

test("a path root can also name an ADT or a local record", async () => {
  const { highlight } = await open(`data input { Empty ready(n: number) }
type Item = { seed: number }
machine Demo {
  input { item: Item }
  context { input: Item = input.item }
  ruleset pick -> input {
    ctx.input.seed == 0 => input.Empty
    | Option.Some(ctx.input) is Option.Some(input) => input.ready(input.seed)
    | _ => input.ready(0)
  }
  initial S final S
}`)
  const { has } = await highlight()
  has("Item = ^input.item", "input", "keyword")
  has("ctx.^input.seed", "input", "property")
  has("=> ^input.Empty", "input", "enum")
  has("=> input.^Empty", "Empty", "enumMember", "readonly")
  has("=> ^input.ready(input", "input", "enum")
  has("ready(^input.seed", "input", "variable", "readonly")
  has("ready(input.^seed", "seed", "property", "readonly")
})

test("null and linked nullary variants are constants across files, patterns and values", async () => {
  const { highlight } = await open(
    `machine Desk {
    context { empty: stage | null = null }
    facts { missing = ctx.empty is null }
    ruleset pick -> stage {
      ctx.empty is stage. /* tag */ empty => stage.empty
      | ctx.empty is stage.Ready(x) => stage.Ready(x)
      | _ => stage.
         empty
    }
  }`,
    "data stage { empty Ready(x: number) }",
  )
  const { has } = await highlight()
  for (const marker of ["stage | ^null", "= ^null", "is ^null"]) {
    has(marker, "null", "variable", "readonly", "defaultLibrary")
  }
  has("ctx.^empty is null", "empty", "property")
  has("/* tag */ ^empty", "empty", "enumMember", "readonly")
  has("=> stage.^empty", "empty", "enumMember", "readonly")
  has("stage.\n         ^empty", "empty", "enumMember", "readonly")
  has("is stage.^Ready", "Ready", "type")
  has("=> stage.^Ready", "Ready", "function")
})

test("hover fences quoted type literals, including long sequences of backticks", async () => {
  const { hover } = await open('type Label = "````' + "a`".repeat(130000) + '"')
  await hover("type ^Label", "Label", '`````statechart\ntype Label = "````')
})

test("hover and semantic tokens distinguish an optional guard, its parameter and context fields", async () => {
  const { hover, highlight } = await open(
    `machine Desk {
    context { limit: number = 4 }
    events { GO(n: number) }
    guards { available accept(row: Request) { row.n <= ctx.limit } }
    initial Idle state Idle { on GO [guard available and guard accept(event)] -> Yes } final Yes
  }`,
    "type Request = { n: number }",
  )
  const { has } = await highlight()
  has("available ^accept(", "accept", "function", "declaration")
  has("and guard ^accept(", "accept", "function")
  has("{ ^row.n", "row", "parameter")
  has("row.^n", "n", "property", "readonly")
  has("^ctx.limit", "ctx", "keyword")
  await hover(
    "and guard ^accept(",
    "accept",
    "guard accept(row: Request) { row.n <= ctx.limit } // optional host override",
  )
  await hover("{ ^row.n", "row", "row: Request")
  await hover("ctx.^limit", "limit", "limit: number")
})

test("pure guard and value calls share hover and link parameter reads", async () => {
  const { hover, highlight } = await open(
    `machine G {
    events { GO(req: Req) }
    predicate accepts(row: Req) { row.count > 0 }
    facts(event: GO) { yes = accepts(event.req) }
    initial A state A { on GO [accepts(event.req)] -> B } final B
  }`,
    "type Req = { count: number }",
  )
  const { has } = await highlight()
  has("predicate ^accepts", "accepts", "function", "declaration")
  has("[^accepts", "accepts", "function")
  has("= ^accepts", "accepts", "function")
  has("{ ^row.count", "row", "parameter")
  has("row.^count", "count", "property", "readonly")
  for (const mark of ["[^accepts", "= ^accepts"])
    await hover(mark, "accepts", "predicate accepts(row: Req)")
  await hover("{ ^row.count", "row", "row: Req")
  await hover("row.^count", "count", "count: number")
})

test("an imported constructor conflicts even if the module never calls it", async () => {
  const { doc } = await open(
    "machine G { predicate Duplicate(x: boolean) { x } initial Done final Done }",
    "error Duplicate",
    false,
  )
  expect(doc.diagnostics).toContainEqual(
    expect.objectContaining({ code: "predicate-constructor-conflict" }),
  )
})

test("a built-in leaf uses the registry signature, distinct from user symbols and arguments", async () => {
  const { hover, highlight } = await open(`machine Demo {
    context { toBe: boolean = false }
    events { GO }
    initial A state A { on GO [toBe(ctx.toBe, false)] -> B } final B
  }`)
  const { has } = await highlight()
  has("[^toBe", "toBe", "function", "defaultLibrary")
  has("ctx.^toBe", "toBe", "property")
  await hover("[^toBe", "toBe", "toBe(fieldPath, literal)")
  await hover("[^toBe", "toBe", "Guard leaf only")
  await hover("ctx.^toBe", "toBe", "toBe: boolean")
})

test("domain events and rule signatures stay distinct from type names", async () => {
  const { highlight, hover } = await open(`type GO = string
machine M {
  events { GO(value: GO) AGAIN(value: GO) }
  facts(event: GO | AGAIN) { label = event.value }
  ruleset title(event: GO) -> string { _ => facts.label }
  initial Start state Start { on GO -> match title(event) { _ => End } } final End
}`)
  const { has } = await highlight()
  has("facts(^event:", "event", "keyword")
  has("event: GO | ^AGAIN", "AGAIN", "event")
  has("title(event: ^GO)", "GO", "event")
  await hover("event: GO | ^AGAIN", "AGAIN", "event AGAIN(value: GO)")
  await hover("match ^title(event)", "title", "ruleset title(event: GO) strategy first -> string")
})

test("hover infers a rule result before validation has run", async () => {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const source = `type Policy = { limit: number }
    machine M { ruleset cap(policy: Policy) { _ => policy.limit } }`
  const doc = await parseHelper(Statechart)(source, { validation: false })
  const hover = await Statechart.lsp.HoverProvider!.getHoverContent(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(source.indexOf("cap")),
  })
  expect(hover?.contents).toMatchObject({
    value: expect.stringContaining("ruleset cap(policy: Policy) strategy first -> number"),
  })
})

test("rule hover and tokens show a typed local parameter and the inferred whole result", async () => {
  const { highlight, hover } = await open(`type Policy = { min: number }
machine M {
  events { A(p: Policy) }
  ruleset eligible(event: A, policy: Policy) {
    policy.min > 0 => true _ => false
  }
  initial S state S { on A [ruleset eligible(event,event.p)] -> T } final T
}`)
  const { has } = await highlight()
  has("event: ^A,", "A", "event")
  has("^policy: Policy", "policy", "parameter", "declaration")
  has("^policy.min", "policy", "parameter")
  has("policy.^min", "min", "property", "readonly")
  await hover(
    "ruleset ^eligible(event,event.p)",
    "eligible",
    "ruleset eligible(event: A, policy: Policy) strategy first -> boolean",
  )
  await hover("^policy.min", "policy", "policy: Policy")
})
test("optional event heads and bindings have separate semantic tokens, hover and scopes", async () => {
  const { hover, highlight } = await open(`machine Offers {
    events { BID(amount:number) }
    predicate Some(n:number) { n > 0 }
    ruleset old { Some(1) => true | _ => false }
    ruleset pick(event: Option<BID>) {
      Some(event) if event.amount > 0 => event.amount
      | Some(_) => -1
      | None => 0
    }
    initial A
    state A { on BID -> match pick(Option.Some(event)) { _ => A } }
  }`)
  const { has } = await highlight()
  has("event: ^Option<BID>", "Option", "type", "defaultLibrary")
  has("Option<^BID>", "BID", "event")
  has("^Some(1)", "Some", "function")
  has("^Some(event) if", "Some", "type", "defaultLibrary")
  has("Some(^event) if", "event", "variable", "declaration", "readonly")
  has("if ^event.amount", "event", "variable", "readonly")
  has("Some(event) ^if", "if", "keyword")
  has("| ^None =>", "None", "enumMember", "defaultLibrary", "readonly")
  await hover("event: ^Option", "Option", "event: Option<BID>")
  await hover("^Some(event) if", "Some", "Some(pattern)")
  await hover("| ^None =>", "None", "Option.None")
  await hover("if ^event.amount", "event", "binding event")
  await hover("if event.^amount", "amount", "amount: number")
  await hover("match ^pick", "pick", "pick(event: Option<BID>)")
})
