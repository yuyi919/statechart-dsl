import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"

const { Statechart } = createStatechartServices(EmptyFileSystem)
const parse = parseHelper<Model>(Statechart)
let serial = 0
const types = `type Place = { city: string, zip: number, note?: string }
  type Box = { destination?: Place, code: string }
  type Parcel = Box
  data Stage { Waiting Accepted(box: Box) }
  data Other { Waiting Lost }
  error Refused`
const machine = `machine M {
  input { seed: Parcel }
  context { order: Parcel maybe: Option<Parcel> phase: Stage }
  events { GO(box: Parcel, a: Place, id: number) BACK(box: Box, b: string, id: number) }
  internalEvents { TICK }
  emitted { PAID }
  actions { log(x: unknown) }
  actors { load: Promise<Result<Stage,Refused>> }
  predicate known(n: number) { n > 0 }
  facts { packet = ctx.order forwarded = facts.packet }
  ruleset route -> Stage { _ => Stage.Waiting }
`

async function propose(
  fragment: string,
  siblings: Record<string, string> = {},
  header = types + " " + machine,
) {
  const dir = "file:///contexts-" + ++serial + "/"
  for (const [name, source] of Object.entries(siblings))
    await parse(source, { documentUri: dir + name })
  const marked = header + fragment + "\n}"
  const doc = await parse(marked.replace("^", ""), { documentUri: dir + "model.sc" })
  const offset = marked.indexOf("^")
  const list = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(offset),
  })
  const items = list!.items
  const labels = items.map((i) => i.label).sort()
  expect([...new Set(labels)], fragment).toEqual(labels)
  const apply = (label: string) => {
    const item = items.find((i) => i.label === label)
    assert(item?.textEdit && "range" in item.textEdit, fragment + " missing " + label)
    return TextDocument.applyEdits(doc.textDocument, [item.textEdit])
  }
  return { labels, items, apply, marked }
}

test("deep completion follows only visible receivers, including optional records and sibling aliases", async () => {
  const cases = [
    "context { place: string = input.seed.destination.^ }",
    "state A(x: Parcel) { entry log(input.x.destination.^) }",
    "facts { a = ctx.order.destination.^ }",
    "facts { a = ctx.order /* note */ . destination. /* cursor */ ^ }",
    "facts { a = facts.forwarded.destination.^ }",
    "ruleset r(event: GO) { _ => event.box.destination.^ }",
    "ruleset r(p: Parcel) { _ => p.destination.^ }",
    "guards { g(p: Parcel) { p.destination.^ } }",
    "predicate has(p: Parcel) { p.destination.^ }",
    "state A { on GO | BACK / log(event.box.destination.^) }",
    "state A { on GO -> match route { Stage.Accepted(p) => A / log(p.destination.^) } }",
    "choice Check { match ctx.order.destination.^ { _ => A } }",
    "state A { on GO -> match route { _ => A / log(facts.forwarded.destination.^) } }",
    "actors { read: Promise<Parcel> } state A { invoke read { onDone / log(event.output.destination.^) } }",
    "state A { invoke job: Child { onDone / log(event.output.destination.^) } }",
    "ruleset opt(event: Option<GO | BACK>) { Some(event) if event.box.destination.^ => 1 | Some(_) => 0 | None => 0 }",
    "ruleset opt(event: Option<GO | BACK>) { Some({box}) => box.destination.^ | Some(_) => 0 | None => 0 }",
    "ruleset opt(event: Option<GO>) { Some(payload) => payload.box.destination.^ | None => 0 }",
    "guards { g { ctx.maybe is Option.Some(order) if order.destination.^ } }",
    "ruleset side { ctx.maybe is Option.Some(packet) => packet.destination.^ _ => 0 }",
  ]
  const siblings = {
    "types.sc": types,
    "child.sc": "machine Child { output: Parcel }",
    "nested/types.sc": "type Place = { foreign: number }",
  }
  for (const fragment of cases) {
    const { labels, apply, marked } = await propose(fragment, siblings, machine)
    expect(labels, fragment).toEqual(["city", "note", "zip"])
    expect(apply("city")).toBe(marked.replace("^", "city"))
  }
}, 15000)

test("unknown, incomplete, protected, recursive and union paths stay within their declared shapes", async () => {
  for (const expr of [
    "ctx.unknown.",
    "ctx.order.missing.",
    "ctx.order..",
    "ctx.protectedBox.prototype.",
    "facts.ghost.",
    "ctx.maybe.value.",
    "ctx.anything.",
    "ctx.opaque.",
  ]) {
    const { labels } = await propose(
      `context {protectedBox: { prototype: Parcel } anything: any opaque: unknown} facts { x = ${expr}^ }`,
    )
    expect(labels, expr).toEqual([])
  }
  expect(
    (
      await propose(
        "type Tree={ next?: Tree, item: Box } context { root: Tree } facts { f=ctx.root.next.next.item.^ }",
      )
    ).labels,
  ).toEqual(["code", "destination"])
  expect(
    (
      await propose(
        "context { union: { a: string, x: Place } | { b: string, x: Box } } facts { f=ctx.union.^ }",
      )
    ).labels,
  ).toEqual(["x"])
  expect(
    (
      await propose(
        "context { union: { a: string, x: Place } | { b: string, x: Box } } facts { f=ctx.union.x.^ }",
      )
    ).labels,
  ).toEqual([])
  expect((await propose("facts { a=facts.b.destination.^ b=facts.a }")).labels).toEqual([])
  expect(
    (
      await propose(
        "facts { a=ctx.order.destination.^ }",
        { "a.sc": types, "b.sc": "type Parcel = { hidden: Place }" },
        machine,
      )
    ).labels,
  ).toEqual([])
  expect(
    (await propose("ruleset r(event: Option<GO>) { Some(_) => event.value.^ | None => 0 }")).labels,
  ).toEqual([])
})

test("replace only the current segment, including a missing segment between dots", async () => {
  for (const fragment of [
    "facts { a=ctx.order.de^ad.city }",
    "facts { a=ctx.order.^.city }",
    "facts { a=ctx.order. /* 📦 */ de^ad.city }",
  ]) {
    const { apply, marked } = await propose(fragment)
    expect(apply("destination")).toBe(marked.replace(/\w*\^\w*/, "destination"))
  }
})

test("event tag proofs only select fields in the guarded conjunct and its result", async () => {
  const common = ["box", "id", "type"]
  const a = ["a", ...common]
  const r = (arms: string) =>
    propose("ruleset access(event: GO | BACK) { " + arms + " }").then((c) => c.labels)
  expect(await r("event.^ => 1 _ => 0")).toEqual(common)
  expect(await r('event.type == "GO" and event.^ => 1 _ => 0')).toEqual(a)
  expect(await r('"GO" == event.type => event.^ _ => 0')).toEqual(a)
  expect(await r('event.type == "GO" => event.a.^ _ => 0')).toEqual(["city", "note", "zip"])
  expect(await r('event.type == "GO" or event.^ => 1 _ => 0')).toEqual(common)
  expect(await r('not (event.type == "GO") => event.^ _ => 0')).toEqual(common)
  expect(await r('event.type == "GO" => 1 | event.^ => 2 _ => 0')).toEqual(common)
  expect(
    (await propose('facts(event: GO | BACK){ flag=event.type == "GO" and event.^ }')).labels,
  ).toEqual(a)
  expect(
    (
      await propose(
        'ruleset opt(event: Option<GO | BACK>) { Some(event) if event.type == "GO" => event.^ | Some(_) => 0 | None => 0 }',
      )
    ).labels,
  ).toEqual(common)
})

test("pure values do not inherit roots or contextual words and lexical declarations win", async () => {
  const blocked = [
    "event",
    "facts",
    "input",
    "output",
    "assign",
    "guard",
    "predicate",
    "if",
    "choice",
    "fails",
    "first",
    "max",
    "count",
    "raise",
    "emit",
    "toBe",
    "route",
  ]
  for (const decl of ["predicate can(p: Parcel) { ^ }", "guards { can(p: Parcel) { ^ } }"]) {
    const { labels } = await propose(decl)
    expect(labels).toEqual(expect.arrayContaining(["p", "known", "true", "false", "not"]))
    for (const name of blocked) expect(labels).not.toContain(name)
    expect(labels.includes("ctx")).toBe(decl.startsWith("guards"))
  }
  expect((await propose("predicate yes(event: Parcel) { event.^ }")).labels).toEqual([
    "code",
    "destination",
  ])
  expect((await propose("guards { yes(ctx: Place) { ctx.^ } }")).labels).toEqual([
    "city",
    "note",
    "zip",
  ])
  expect(
    (await propose("guards { yes { ctx.maybe is Option.Some(ctx) if ctx.^ } }")).labels,
  ).toEqual(["code", "destination"])
  expect((await propose("predicate can(p: Parcel) { ctx.order.^ }")).labels).toEqual([])
  expect((await propose("guards { yes { facts.forwarded.^ } }")).labels).toEqual([])
  expect((await propose("facts { f=^ }")).labels).not.toContain("event")
  expect((await propose("ruleset r { _ => ^ }")).labels).not.toContain("event")
  expect((await propose("ruleset r(p:Parcel) { p is { code } => ^ }")).labels).toEqual(
    expect.arrayContaining(["p", "code", "facts", "ctx"]),
  )
  expect((await propose("ruleset r(p:Parcel) { p is { code } => 1 _=> ^ }")).labels).not.toContain(
    "code",
  )
  expect((await propose("state A { on GO / log(^) }")).labels).not.toContain("facts")
})

test("empty value positions use the same static and guard scopes as member edits", async () => {
  const onlyLiterals = ["false", "null", "true"]
  expect((await propose("initial A(^) state A(n:number)")).labels).toEqual(onlyLiterals)
  expect((await propose("state A { initial B(1, ^) state B(x:number,y:number) }")).labels).toEqual(
    onlyLiterals,
  )
  expect((await propose("context { display:string = ^ }")).labels).toEqual([
    "false",
    "input",
    "null",
    "true",
  ])
  expect((await propose("guards { can { context.^ } }")).labels).toEqual([])
  expect((await propose("facts { id = context.order.^ }")).labels).toEqual([])
  expect((await propose("state A { on GO [toBe(^)] -> A }")).labels).toEqual(["ctx", "event"])
  expect((await propose("state A { on GO [toBe(event.id, ^)] -> A }")).labels).toEqual(onlyLiterals)
  expect((await propose("state A { on GO [toBe(event.id, ctx.^)] -> A }")).labels).toEqual([])
  expect((await propose("state A { on GO [toBe(event.box.^, null)] -> A }")).labels).toEqual([
    "code",
    "destination",
  ])
})
