import { readFileSync } from "node:fs"
import { EmptyFileSystem, TextDocument, URI } from "langium"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices } from "../src/index.js"

type Sources = Record<string, string>

async function open(files: Sources, valid = true) {
  const { shared, Statechart } = createStatechartServices(EmptyFileSystem)
  const { LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = shared.workspace
  const docs = Object.entries(files).map(([path, source]) => {
    const doc = LangiumDocumentFactory.fromString(
      source,
      URI.parse("file:///editor/" + path + ".sc"),
    )
    LangiumDocuments.addDocument(doc)
    return doc
  })
  await DocumentBuilder.build(docs, { validation: true })
  if (valid)
    for (const doc of docs)
      expect(
        doc.diagnostics?.filter((d) => d.severity === 1),
        doc.uri.path,
      ).toEqual([])
  return { docs, lsp: Statechart.lsp, workspace: shared.workspace }
}

// Mark just one symbol. Its declaration is marked first or with an explicit '!'.
// Re-open the edited module and check each reference in both directions.
async function check(files: Sources, newName = "updated", ...conflicts: string[]) {
  const sources = (rename: boolean) =>
    Object.fromEntries(
      Object.entries(files).map(([key, source]) => [
        key,
        source.replace(/«!?(\w+)»/g, rename ? newName : "$1"),
      ]),
    )
  const expected = sources(true)
  for (const renamed of [false, true]) {
    const { docs, lsp } = await open(sources(renamed))
    const sites = docs.flatMap((doc, i) => {
      const uri = doc.uri.toString()
      let shift = 0
      return [...Object.values(files)[i]!.matchAll(/«!?(\w+)»/g)].map((match) => {
        const start = match.index + shift
        const size = renamed ? newName.length : match[1]!.length
        shift += size - match[0].length
        const range = {
          start: doc.textDocument.positionAt(start),
          end: doc.textDocument.positionAt(start + size),
        }
        return {
          doc,
          uri,
          range,
          declaration: match[0].startsWith("«!"),
          params: { textDocument: { uri }, position: range.start },
        }
      })
    })
    sites.sort((a, b) => Number(b.declaration) - Number(a.declaration))
    const [decl] = sites
    assert(decl && sites.length >= 2)
    for (const { doc, params, range } of sites) {
      const links = await lsp.DefinitionProvider!.getDefinition(doc, params)
      expect(links).toMatchObject([
        {
          targetUri: decl.uri,
          targetSelectionRange: decl.range,
          originSelectionRange: range,
        },
      ])
      const refs = await lsp.ReferencesProvider!.findReferences(doc, {
        ...params,
        context: { includeDeclaration: !renamed },
      })
      expect(refs).toEqual(
        expect.arrayContaining(
          sites.slice(renamed ? 1 : 0).map(({ uri, range }) => ({ uri, range })),
        ),
      )
      expect(refs).toHaveLength(sites.length - Number(renamed))
      expect(await lsp.RenameProvider!.prepareRename(doc, params)).toEqual(range)
    }
    if (renamed) return
    for (const { doc, params } of [decl, sites.at(-1)!]) {
      for (const conflict of conflicts)
        expect(
          await lsp.RenameProvider!.rename(doc, { ...params, newName: conflict }),
          conflict,
        ).toBeUndefined()
      const edit = await lsp.RenameProvider!.rename(doc, { ...params, newName })
      assert(edit?.changes)
      expect(Object.keys(edit.changes).sort()).toEqual([...new Set(sites.map((s) => s.uri))].sort())
      for (const [i, file] of docs.entries()) {
        expect(
          TextDocument.applyEdits(file.textDocument, edit.changes[file.uri.toString()] ?? []),
        ).toBe(Object.values(expected)[i])
      }
    }
  }
}

function checkout(name: string) {
  return readFileSync(
    new URL("../../../examples/models/checkout/" + name + ".sc", import.meta.url),
    "utf8",
  )
}

test("child names include all same-directory invokes and exclude another checkout", async () => {
  await check(
    {
      payment: checkout("payment").replace("PaymentFlow", "«PaymentFlow»"),
      checkout: checkout("checkout").replaceAll("PaymentFlow", "«PaymentFlow»"),
      "other/payment": checkout("payment"),
      "other/checkout": checkout("checkout"),
    },
    "CardFlow",
  )
})

// These three cases each validate and preview several renames across all six
// files. Allow for cold parser startup on shared CI workers.
const werewolfTimeout = 15_000

function werewolf() {
  const read = (name: string) =>
    readFileSync(new URL(`../../../examples/models/werewolf/${name}.sc`, import.meta.url), "utf8")
  return {
    types: read("types"),
    speech: read("speech-phase"),
    game: read("werewolf-game"),
    night: read("night-phase"),
    day: read("day-phase"),
    death: read("death-resolution"),
  }
}

test(
  "WerewolfGame links both SpeechPhase invokes without renaming their alias",
  async () => {
    const files = werewolf()
    await check(
      {
        ...files,
        speech: files.speech.replace("machine SpeechPhase", "machine «SpeechPhase»"),
        game: files.game.replaceAll("speech: SpeechPhase", "speech: «SpeechPhase»"),
      },
      "SpeakingRound",
      "NightPhase",
    )
  },
  werewolfTimeout,
)

test(
  "SpeechPhase input keys link both parent calls but not the same-named context field",
  async () => {
    const files = werewolf()
    await check(
      {
        ...files,
        speech: files.speech
          .replace("current:", "«current»:")
          .replace("input.current", "input.«current»"),
        game: files.game.replaceAll("current:", "«current»:"),
      },
      "speaker",
      "by",
    )
  },
  werewolfTimeout,
)

test(
  "SpeechReply.Next links the shared ADT, child constructors and parent matches",
  async () => {
    const files = werewolf()
    await check(
      {
        ...files,
        types: files.types.replace("Next(", "«Next»("),
        speech: files.speech.replaceAll("SpeechReply.Next", "SpeechReply.«Next»"),
        game: files.game.replaceAll("SpeechReply.Next", "SpeechReply.«Next»"),
      },
      "Turn",
      "Completed",
    )
  },
  werewolfTimeout,
)

test("types include nested signatures, constructors and patterns but not a private homonym", async () => {
  await check(
    {
      types: "data «Reply» { Paid(id: string) Empty } type Batch = ReadonlyArray<«Reply»>",
      child: `machine Child {
      output: «Reply»
      initial A final A output «Reply».Paid("yes")
    }`,
      app: `machine App {
      initial Wait
      state Wait { invoke work: Child {
        onDone -> match event.output { «Reply».Paid(id) => Ok(id) | «Reply».Empty => Failed }
      } }
      state Ok(id: string) { after 1ms -> Failed }
      final Failed
    }`,
      "other/app": "machine Other { type Reply = number context { id: Reply = 1 } }",
    },
    "Response",
  )
})

test("qualified state references rename one segment and preserve every target", async () => {
  await check(
    {
      model: `machine M {
    events { GO NEXT }
    initial Start
    state Start { on GO -> Flow.«Pending» }
    state Flow { initial «Pending» state «!Pending» { on NEXT -> Start } }
    final Accepted
  }`,
    },
    "Accepted",
  )
})

test("ADT variants belong to their owner, including zero-argument values and patterns", async () => {
  await check(
    {
      types: "data A { «Ready» Trouble(code: number) } data B { Ready Trouble(code: number) }",
      m: `machine M {
      context { a: A = A.«Ready» b: B = B.Ready }
      ruleset before -> A { ctx.b is B.Ready => A.«Ready» | _ => A.Trouble(1) }
      ruleset ready -> boolean { ctx.a is A.«Ready» => true | _ => false }
      events { GO }
      initial Start
      state Start { on GO -> match before { A.«Ready» => Done | A.Trouble(_) => Start } }
      final Done
    }`,
    },
    "Pending",
  )
  await check(
    {
      types: "data A { Ready «Trouble»(code: number) } data B { Trouble(code: number) }",
      m: `machine M {
      context { a: A = A.«Trouble»(2) b: B = B.Trouble(2) }
      ruleset code -> number {
        ctx.a is A.«Trouble»(code: n) if n > 0 => n
        | ctx.b is B.Trouble(code: n) => n
        | _ => 0
      }
    }`,
    },
    "Issue",
  )
})

test("named payload keys follow the ADT or error, positional and named bindings stay local", async () => {
  await check({
    types: "data A { Problem(«code»: number) } error Problem(code: number)",
    m: `machine M {
      context { a: A = A.Problem(3) p: Problem = Problem(7) }
      ruleset code -> number {
        ctx.a is A.Problem(«code»: code) => code
        | ctx.p is Problem(code: code) => code
        | _ => ctx.a.«code»
      }
    }`,
  })
  await check(
    {
      m: `error Failure(code: number) machine M {
    context { p: Failure = Failure(1) }
    ruleset code -> number {
      ctx.p is Failure(«code») if «code» > 1 => «code»
      | ctx.p is Failure(code: code) => code
      | _ => ctx.p.code
    }
  }`,
    },
    "why",
  )
})

test("shadowed value roots never capture constructor calls or nested bindings", async () => {
  await check(
    {
      m: `newtype Id = number machine M {
    context { x: Id = Id(1) }
    ruleset result -> Id {
      ctx.x is Id(«Id») if ctx.x is Id(Id) if Id > 0 => Id(«Id»)
      | _ => ctx.x
    }
  }`,
    },
    "key",
  )
})

test("child input keys, context writes and refinements are distinct from state parameters", async () => {
  await check(
    {
      payment: checkout("payment")
        .replace("input { orderId", "input { «orderId»")
        .replace("input.orderId", "input.«orderId»"),
      checkout: checkout("checkout").replaceAll("PaymentFlow(orderId", "PaymentFlow(«orderId»"),
    },
    "paymentId",
  )
  await check({
    checkout: checkout("checkout").replaceAll("receipt", "«receipt»"),
    payment: checkout("payment"),
  })
  await check({
    m: `machine M {
    input { key: string }
    context { key: string = input.key }
    actions { log(key: string) }
    initial A
    state A { after 1ms -> B(ctx.key) }
    state B(«key»: string) { entry log(input.«key») after 1ms -> A assign { key = input.«key» } }
  }`,
  })
})

test("field resolution crosses aliases, nested records, facts, choice, shorthand and event parameters", async () => {
  await check(
    {
      types:
        "type Entry = { «price»: number } type Sale = { line: Entry } type Other = { price: number }",
      shop: `machine Shop {
      input { sale: Sale }
      context { sale: Sale = input.sale price: number = 0 }
      events { ADD(sale: Sale, price: number) CANCEL(line: Other) }
      facts(event: ADD) { item = event.sale.line cost = facts.item.«price» }
      ruleset total -> number {
        ctx.sale is { line: { «price» } } if «price» > 0 => «price»
        | _ => ctx.sale.line.«price»
      }
      actions { log(price: number) }
      initial A
      state A {
        on ADD -> Check assign { price = event.sale.line.«price» } / log(event.price)
        on CANCEL -> Done / log(event.line.price)
      }
      choice Check { match ctx.sale.line.«price» { 0 => A | _ => Done } }
      final Done
    }`,
    },
    "amount",
  )
})

test("binding projections retain the selected payload including child output and if narrowing", async () => {
  await check({
    types: "type Entry = { «price»: number } data Reply { Paid(item: Entry) Empty }",
    child: "machine Child { output: Reply initial D final D output Reply.Empty }",
    shop: `machine Shop {
      actions { log(n: number) }
      initial A
      state A { invoke order: Child {
        onDone -> match event.output {
          Reply.Paid(item: p) if p.«price» > 0 => Done / log(p.«price»)
          | _ => Done
        }
      } }
      final Done
    }`,
    more: `machine Proof {
      events { GO(reply: Option<Reply>) }
      ruleset price(event: GO) -> number {
        event.reply is Option.Some(r) if r is Reply.Paid(_) and r.item.«price» > 0 => r.item.«price»
        | _ => 0
      }
    }`,
  })
})

test("event fields use the actual event and untouched string/comment text", async () => {
  await check({
    m: `machine M {
    context { item: string = "item" }
    events { A(«item»: string) B(item: string) }
    initial S
    state S {
      on A -> S assign { item = event.«item» } // event.item
      on B -> S assign { item = event.item }
    }
  }`,
  })
})

async function rejected(marked: string, ...names: string[]) {
  assert(marked.includes("^"))
  const { docs, lsp } = await open({ m: marked.replace("^", "") })
  const doc = docs[0]!
  const params = {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(marked.indexOf("^")),
  }
  for (const newName of names)
    expect(await lsp.RenameProvider!.rename(doc, { ...params, newName }), newName).toBeUndefined()
}

function patrolBot() {
  return readFileSync(
    new URL("../../../examples/models/patrol-bot/patrol-bot.sc", import.meta.url),
    "utf8",
  )
}

test("PatrolBot links Reading.value through Result.Ok patterns, if and assignments", async () => {
  const source = patrolBot()
  const bot = source.replace(/\/\/.*|\bvalue\b/g, (token) =>
    token === "value" ? "«value»" : token,
  )
  await check({ bot }, "reading")
  // A shorthand rename must not capture input.point or ctx.a in the same arm.
  await rejected(source.replace("value?", "^value?"), "input", "ctx")
  await rejected(source.replace("Result.Ok", "Result.^Ok"), "Accepted")
})

test("PatrolBot separates state input from the probe signature and links both guard uses", async () => {
  const source = patrolBot()
  const bot = source
    .replace("Scanning(point:", "Scanning(«point»:")
    .replaceAll("input.point", "input.«point»")
  await check({ bot }, "station")
  await check({ bot: source.replaceAll("canProbe", "«canProbe»") }, "hasReserve")
  await check({ bot: source.replaceAll("Refused", "«Refused»") }, "Offline")
})

test("unsafe edits fail closed even when the renamed source would still parse", async () => {
  await rejected(
    "data D { A B } machine M { context { x: D = D.^A } }",
    "B",
    "A.B",
    "type",
    "_",
    "1",
    "ok/* */",
  )
  await rejected("type T = { ^x: number, y: number }", "y", "_tag")
  await rejected("type T = { n: number } machine M { input { x: ^T } }", "M", "string", "Result")
  await rejected(
    `machine M {
    events { GO }
    initial Flow
    state Flow { initial A state A { on GO -> Done } final ^Pending }
    final Done
  }`,
    "Done",
  )
  await rejected(
    `machine M {
    context { n: number = 1 }
    events { GO(v: Option<number>) }
    ruleset r(event: GO) -> number { event.v is Option.Some(^v) if ctx.n > 0 => v | _ => 0 }
  }`,
    "ctx",
  )
  await rejected(
    `machine M {
    events { A(^value: number) B(value: number) }
    ruleset r(event: A | B) -> number { _ => event.value }
  }`,
    "x",
  )
  await rejected(
    `machine M {
    events { A(value: number) B(value: number) }
    ruleset r(event: A | B) -> number { _ => event.^value }
  }`,
    "x",
  )
})

test("a client URI with a raw drive letter or plus keeps its spelling in workspace edits", async () => {
  for (const uri of ["file:///D:/a%20b/fees.sc", "file:///a/pay+fees.sc"]) {
    const { shared, Statechart } = createStatechartServices(EmptyFileSystem)
    const { LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = shared.workspace
    const doc = LangiumDocumentFactory.fromString("type Charge = number", URI.parse(uri))
    LangiumDocuments.addDocument(doc)
    await DocumentBuilder.build([doc], { validation: true })
    const params = { textDocument: { uri }, position: doc.textDocument.positionAt(6) }
    const edit = await Statechart.lsp.RenameProvider!.rename(doc, { ...params, newName: "Total" })
    expect(TextDocument.applyEdits(doc.textDocument, edit?.changes?.[uri] ?? [])).toEqual(
      "type Total = number",
    )
  }
})

test("a recovering sibling cannot leave part of a public rename behind", async () => {
  for (const name of ["Cost", "Total"]) {
    const { docs, lsp } = await open(
      {
        a: "type Cost = number",
        b: "type " + name + " = number machine B {",
        "other/a": "type Total = number",
      },
      false,
    )
    const doc = docs[0]!
    const params = {
      textDocument: { uri: doc.uri.toString() },
      position: doc.textDocument.positionAt(6),
    }
    expect(await lsp.RenameProvider!.rename(doc, { ...params, newName: "Total" })).toBeUndefined()
  }
})

test("fixed keys and discriminants cannot be rewritten as ordinary identifiers", async () => {
  await rejected('type R = { ^id: number } type K = "id" type S = Pick<R, K>', "code")
  await rejected('type R = { ^id: number } type S = Omit<R, "id">', "code")
  await rejected('type R = { ^id: number } type S = Omit<R, "code">', "code")
  await rejected(
    `type R = { ^id: string } type S = Record<"id", string>
    machine M { events { A(s: S) B(s: R) } ruleset x(event: A | B) -> string { _ => event.s.id } }`,
    "code",
  )
  await rejected(
    `machine M { events { ^SUBMIT(id: number) ABORT }
    ruleset r(event: SUBMIT | ABORT) -> number { event.type == "SUBMIT" => event.id | _ => 0 } }`,
    "DONE",
  )
  await check({
    m: `type R = { «id»: string } type S = { id: number } type K = Pick<S, "id">
    machine M { input { r: R } context { code: string = input.r.«id» } }`,
  })
})

test("renames cannot collide with v6 identifiers, generated helpers or protected keys", async () => {
  await rejected("machine M { initial S final ^S }", "constructor")
  await rejected("type ^Row = { id: string }", "import")
  await rejected('machine M { context { ^x: string = "" } }', "__proto__")
  await rejected("data A { ^Open Closed isReady }", "isClosed", "Ready")
  await rejected("data A { Good(^code: string) }", "_adt", "_tag")
  await rejected("data A { ^Good } machine M { }", "_")
  await rejected(
    "machine M { ruleset ^r -> number { _ => 1 } ruleset other -> number { _ => 2 } }",
    "otherWithTrace",
  )
})

test("field origins survive utility aliases, recursive records and built-in payloads", async () => {
  await check({
    m: `type Entry = { «price»: number, next?: Entry }
    type Item = Entry | null
    type Row = NonNullable<Item>
    type Answer = Result<Readonly<Row>, string>
    machine M {
      input { row: Row a: Exclude<Item, null> b: Extract<Item, Entry> }
      context { x: number = input.row.«price» y: number = input.a.«price» z: number = input.b.«price» }
      events { GO(result: Answer) }
      ruleset cost(event: GO) -> number {
        event.result is Result.Ok(r) => r.«price»
        | _ => 0
      }
    }`,
  })
})

test("editing waits for the same snapshot of every live buffer, even when selected elsewhere", async () => {
  const { docs, lsp, workspace } = await open({
    type: "type Cost = number",
    user: "machine M { input { cost: Cost } }",
  })
  const doc = docs[0]!
  const use = docs[1]!
  const params = {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(5),
    newName: "Price",
  }
  const unsaved = TextDocument.create(
    use.uri.toString(),
    "statechart",
    27,
    "// unsaved\n" + use.textDocument.getText(),
  )
  workspace.TextDocuments.set(unsaved)
  expect(await lsp.RenameProvider!.rename(doc, params)).toBeUndefined()
  await workspace.DocumentBuilder.update([use.uri], [])
  const edit = await lsp.RenameProvider!.rename(doc, params)
  expect(TextDocument.applyEdits(unsaved, edit!.changes![use.uri.toString()]!)).toEqual(
    "// unsaved\nmachine M { input { cost: Price } }",
  )
})

test("definition and references preserve the compound state, region and neighboring branches", async () => {
  await check(
    {
      m: `machine M {
    events { GO }
    initial A state A { on GO -> Flow.«Left».Pending }
    parallel Flow {
      region «!Left» { initial Pending state Pending { on GO -> A } }
      region Right { initial Pending state Pending { on GO -> A } }
    }
  }`,
    },
    "first",
  )
  await check(
    {
      m: `machine M {
    events { GO }
    initial A state A { on GO -> «Flow».Pending }
    state «!Flow» { initial Pending state Pending { on GO -> A } }
  }`,
    },
    "count",
  )
})

test("recovery preserves a valid navigation path but cannot expose an incomplete edit", async () => {
  const { docs, lsp } = await open(
    { m: "machine M { events { GO } initial A state A { on GO -> Flow.Missing } final Flow }" },
    false,
  )
  const doc = docs[0]!
  const params = {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(doc.textDocument.getText().lastIndexOf("Flow")),
  }
  expect(await lsp.RenameProvider!.rename(doc, { ...params, newName: "NewFlow" })).toBeUndefined()
  const broken = await open(
    { m: "machine M { events { GO } initial A state A { on GO -> A }" },
    false,
  )
  const current = broken.docs[0]!
  const text = current.textDocument.getText()
  const at = {
    textDocument: { uri: current.uri.toString() },
    position: current.textDocument.positionAt(text.lastIndexOf("GO")),
  }
  const result = await broken.lsp.DefinitionProvider!.getDefinition(current, at)
  expect(result?.[0]?.targetSelectionRange.start).toEqual(
    current.textDocument.positionAt(text.indexOf("GO")),
  )
  expect(await broken.lsp.RenameProvider!.prepareRename(current, at)).toBeUndefined()
  expect(
    await broken.lsp.RenameProvider!.rename(current, { ...at, newName: "START" }),
  ).toBeUndefined()
})

test("read-only captures on unknown shapes have local navigation without inventing a field", async () => {
  const { docs, lsp } = await open({
    m: `machine M {
    events { GO(dataIn: unknown) }
    ruleset r(event: GO) -> string { event.dataIn is { memo } if memo is string => memo | _ => "" }
  }`,
  })
  const doc = docs[0]!
  const source = doc.textDocument.getText()
  const pos = {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(source.lastIndexOf("memo")),
  }
  const [link] = (await lsp.DefinitionProvider!.getDefinition(doc, pos)) ?? []
  expect(link?.targetSelectionRange.start).toEqual(
    doc.textDocument.positionAt(source.indexOf("memo")),
  )
  expect(
    await lsp.ReferencesProvider!.findReferences(doc, {
      ...pos,
      context: { includeDeclaration: true },
    }),
  ).toHaveLength(3)
  expect(await lsp.RenameProvider!.rename(doc, { ...pos, newName: "comment" })).toBeUndefined()
})

test("rejects edits with one fixed receiver or a spelling-dependent discriminant", async () => {
  await rejected(
    `type R = { ^length: number }
    machine M { events { GO(v: R | string) } ruleset r(event: GO) -> number { _ => event.v.length } }`,
    "x",
  )
  await rejected(
    `type R = { ^x: number }
    machine M { events { GO(v: R | string) } ruleset r(event: GO) -> number { _ => event.v.x } }`,
    "length",
  )
  await rejected(
    `data D { ^A B } machine M { events { GO(n: D) }
    ruleset r(event: GO) -> boolean { event.n._tag == "A" => true | _ => false } }`,
    "C",
  )
  await rejected(
    "data ^Flag { Ready } machine M { context { flag: Flag = Flag.Ready } }",
    "ctx",
    "event",
    "implementM",
  )
  await rejected("data implementNew { Empty } machine ^M { initial A final A }", "New")
})

test("short constructors, patterns and signatures retain their type declarations", async () => {
  await check(
    {
      types: "newtype «Id» = number",
      app: `machine M {
      context { x: «Id» = «Id»(1) }
      ruleset id -> number { ctx.x is «Id»(n) => n | _ => 0 }
    }`,
    },
    "Key",
  )
  await check(
    {
      types: "error «Timeout»",
      app: `machine M {
      actors { load: Promise<string> fails «Timeout» }
      context { x: «Timeout» = «Timeout»() }
      ruleset timedOut -> boolean { ctx.x is «Timeout»() => true | _ => false }
    }`,
    },
    "Expired",
  )
})

test("a duplicate owner cannot claim a member in an ambiguous module", async () => {
  const { docs, lsp } = await open(
    {
      a: "data Msg { Item } data Msg { Item } machine M { context { current: Msg = Msg.Item } }",
    },
    false,
  )
  const doc = docs[0]!
  expect(doc.diagnostics?.map((d) => d.code)).toContain("duplicate-module-symbol")
  const text = doc.textDocument.getText()
  for (const index of [text.lastIndexOf("Msg"), text.lastIndexOf("Item")]) {
    const params = {
      textDocument: { uri: doc.uri.toString() },
      position: doc.textDocument.positionAt(index),
    }
    expect((await lsp.DefinitionProvider!.getDefinition(doc, params)) ?? []).toEqual([])
    expect(await lsp.RenameProvider!.prepareRename(doc, params)).toBeUndefined()
  }
})

test("discriminator aliases and nominal payloads selected by string keys block partial edits", async () => {
  await rejected(
    `machine M { events { ^SUBMIT ABORT }
    facts(event: SUBMIT | ABORT) { kind = event.type label = facts.kind }
    ruleset accepted(event: SUBMIT | ABORT) -> boolean { facts.label == "SUBMIT" => true | _ => false } }`,
    "GO",
  )
  await rejected(
    `machine M { events { ^SUBMIT ABORT }
    facts(event: SUBMIT | ABORT) { original = event }
    ruleset accepted(event: SUBMIT | ABORT) -> boolean { facts.original.type == "SUBMIT" => true | _ => false } }`,
    "GO",
  )
  await rejected(
    `data Rating { ^Open Closed }
    machine M { events { SUBMIT(rating: Rating) }
    facts(event: SUBMIT) { tag = event.rating._tag }
    ruleset accepted(event: SUBMIT) -> boolean { "Open" == facts.tag => true | _ => false } }`,
    "Active",
  )
  await rejected(
    'data Rating { Value(^score: number) } type Selected = Pick<Rating, "score">',
    "points",
  )
  await rejected('error Reason(^score: number) type Selected = Omit<Reason, "score">', "points")
})

test("record patterns exclude nominal and primitive alternatives with the same key", async () => {
  await check({
    m: `type Row = { «id»: string }
    data T { Rec(id: string) }
    machine M { events { GO(v: Row | T) }
      ruleset r(event: GO) -> string { event.v is { «id» } => «id» | _ => "" }
    }`,
  })
  await check({
    m: `type Row = { «length»: number }
    machine M { events { GO(v: Row | string) }
      ruleset r(event: GO) -> number { event.v is { «length» } => «length» | _ => 0 }
    }`,
  })
})

test("a prior event tag equality distinguishes otherwise ambiguous fields only in that arm", async () => {
  await check({
    m: `machine M { events { A(«id»: number) B(id: number) }
      ruleset r(event: A | B) -> number {
        ("A" == event.type) and event.«id» > 0 => event.«id»
        | event.type == "B" => event.id
        | _ => 0
      }
    }`,
  })
  await rejected(
    `machine M { events { A(^id: number) B(id: number) }
    ruleset r(event: A | B) -> number { event.type == "A" or event.id > 0 => event.id | _ => 0 } }`,
    "key",
  )
  await rejected(
    `machine M { events { A(^id: number) B(id: number) }
    ruleset r(event: A | B) -> number { event.id > 0 and event.type == "A" => event.id | _ => 0 } }`,
    "key",
  )
})

test("a fact built from one variant retains its payload declaration", async () => {
  await check({
    m: `data D { A(«id»: number) B(id: number) }
    machine M { facts { a = D.A(2) n = facts.a.«id» } }`,
  })
  await rejected(
    `data D { A(^id: number) B(id: number) }
    machine M { events { GO(item: D) }
    ruleset r(event: GO) -> number { _ => event.item.id } }`,
    "code",
  )
  await rejected(
    `data D { ^A(id: number) B(id: number) }
    machine M { facts { item = D.A(2) }
    ruleset r -> boolean { facts.item._tag == "A" => true | _ => false } }`,
    "Other",
  )
})

test("shared handlers keep every event reference and never rename just one shared payload", async () => {
  for (const name of ["A", "B", "NEXT"]) {
    const example = `machine Shared {
      events { A B }
      internalEvents { NEXT }
      initial Open
      state Open { on A | B | NEXT -> Done }
      final Done
    }`
    await check(
      { shared: example.replaceAll(new RegExp("\\b" + name + "\\b", "g"), "«" + name + "»") },
      "updated",
      name === "B" ? "A" : "B",
    )
  }
  const model =
    "machine M { events { A(n:number) B(n:number) } actions { log(n:number) } initial S state S {on A | B / log(event.n)} }"
  for (const name of ["A", "B"]) await rejected(model.replace(name + "(n", name + "(^n"), "amount")
})

test("domain links, typed field uses and event renames respect the local event namespace", async () => {
  await check(
    {
      source: `type GO = string machine M {
    events { «GO»(value: GO) NEXT(value: GO) }
    facts(event: «GO» | NEXT) { id = event.value }
    ruleset echo(event: «GO») -> GO { _ => facts.id }
    initial A state A { on «GO» -> match echo(event) { _ => B } } final B
  }`,
    },
    "READ",
    "NEXT",
  )
  await check({
    source: `machine M { events { GO(«value»: number) NEXT(value: string) }
    ruleset read(event: GO) -> number { _ => event.«value» }
    ruleset label(event: NEXT) -> string { _ => event.value }
 }`,
  })
})
test("optional event arm names never capture a predicate or the outer event, and fields follow the domain", async () => {
  await check(
    {
      main: `machine M {
    events { A(n:number) }
    predicate «Some»(x:number) { x > 0 }
    ruleset ordinary { «Some»(1) => true | _ => false }
    ruleset r(event: Option<A>) {
      Some(n) if «Some»(n.n) => n.n
      | Some(_) => 1 | None => 0
    }
  }`,
    },
    "positive",
  )
  await check(
    {
      main: `machine M {
    events { A(n:number) }
    ruleset r(event: Option<A>) {
      Some(«event») if «event».n > 0 => «event».n
      | Some(event) => event.n | None => 0
    }
  }`,
    },
    "bid",
  )
  await check(
    {
      main: `machine M {
    events { A(«qty»:number) B(qty:string) }
    facts(event: Option<A>) { hit = event is Option.Some(e) if e.«qty» > 0 }
    ruleset r(event: Option<A>) {
      Some({«qty»}) if facts.hit => «qty»
      | Some(e) => e.«qty» | None => 0
    }
  }`,
    },
    "amount",
  )
})
