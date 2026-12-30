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
  return suggest(header + fragment + "\n}", dir)
}

async function suggest(marked: string, dir = "file:///partial-" + ++serial + "/") {
  const doc = await parse(marked.replace("^", ""), { documentUri: dir + "model.sc" })
  const offset = marked.indexOf("^")
  const list = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(offset),
  })
  const items = list!.items
  const labels = items.map((i) => i.label).sort()
  expect([...new Set(labels)], marked).toEqual(labels)
  const apply = (label: string) => {
    const item = items.find((i) => i.label === label)
    assert(item?.textEdit && "range" in item.textEdit, marked + " missing " + label)
    return TextDocument.applyEdits(doc.textDocument, [item.textEdit])
  }
  return { labels, items, apply, marked }
}

test("an EOF inside a state preserves inference from complete preceding rule declarations", async () => {
  const header =
    types +
    " " +
    machine +
    "ruleset pick(event: GO, p: Parcel) { _ => Stage.Waiting } initial A state A { on GO -> "
  for (const start of [
    "match pick(event, ctx.order) { ",
    "C } choice C { match pick(event, ctx.order) { ",
  ]) {
    const qualified = await suggest(header + start + "Stage.Waiting => A | Stage.^")
    expect(qualified.labels).toEqual(["Accepted"])
    expect(qualified.apply("Accepted")).toBe(qualified.marked.replace("^", "Accepted(_)"))
    expect((await suggest(header + start + "^")).labels).toEqual([
      "Stage.Accepted",
      "Stage.Waiting",
      "_",
    ])
  }
  const broken = await suggest(
    types + " " + machine + "ruleset pick { _ => } state A { on GO -> match pick { ^",
  )
  expect(broken.labels).not.toContain("Stage.Accepted")
})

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

test("unqualified branch proposals insert a complete pattern for the selected type only", async () => {
  const heads = ["Stage.Accepted", "Stage.Waiting", "_"]
  const siblings = { "types.sc": types, "child.sc": "machine Child { output: Stage }" }
  for (const site of [
    "state A { on GO -> match route { ^ } }",
    "choice C { match route {^} }",
    "choice C { match ctx.phase { ^ } }",
    "state A { invoke job: Child { onDone -> match event.output { ^ } } }",
    "ruleset pick { _ => Stage.Waiting } state A { on GO -> match pick { ^ } }",
    "type Phase=Stage ruleset pick -> Phase { _=> Stage.Waiting } state A { on GO -> match pick { ^ } }",
    "ruleset test { ctx.phase is ^ => 1 _ => 0 }",
    "guards { allow(s:Stage) { s is ^ } }",
    "predicate allow(s:Stage) { s is ^ }",
  ]) {
    const { labels, marked, apply } = await propose(site, siblings, machine)
    expect(labels, site).toEqual(heads)
    expect(apply("Stage.Accepted")).toBe(marked.replace("^", "Stage.Accepted(_)"))
    expect(apply("Stage.Waiting")).toBe(marked.replace("^", "Stage.Waiting"))
  }
  const after = (first: string) =>
    propose("state A {on GO -> match route { " + first + " => A | ^ }}")
  expect((await after("Stage.Waiting")).labels).toEqual(["Stage.Accepted", "_"])
  expect((await after("Stage.Waiting if true")).labels).toEqual(heads)
  expect((await after("_")).labels).toEqual([])
  const partial = await propose("state A {on GO -> match route { Acc^oops(p) => A / log(p) } }")
  expect(partial.apply("Stage.Accepted")).toBe(partial.marked.replace("Acc^oops", "Stage.Accepted"))
  const explicit = await propose("state A { on GO -> match route { Stage.A^ => A } }")
  expect(explicit.apply("Accepted")).toBe(explicit.marked.replace("A^", "Accepted(_)"))
  const unknown = await propose("state A {on GO -> match missing { ^ }}")
  expect(unknown.labels).not.toContain("Stage.Accepted")
  expect(unknown.labels).not.toContain("event")
})
test("onDone, nested builtins, nominal errors and literal pattern edits reparse", async () => {
  const onDone = (arm: string) =>
    propose("state A {invoke load { onDone -> match event.output { " + arm + " } }}")
  const start = await onDone("^")
  expect(start.labels).toEqual(["Result.Err", "Result.Ok", "_"])
  expect(start.apply("Result.Ok")).toBe(start.marked.replace("^", "Result.Ok(_)"))
  const ok = await onDone("Result.Ok(^) => A")
  expect(ok.labels).toContain("Stage.Accepted")
  expect(ok.labels).not.toContain("Other.Waiting")
  const err = await onDone("Result.Err(^) => A")
  expect(err.apply("Refused")).toBe(err.marked.replace("^", "Refused()"))
  const tags = await propose(
    'context { tag: "go" | "stop" | null } choice C { match ctx.tag { "go" => A | ^ } }',
  )
  expect(tags.labels).toEqual(['"stop"', "_", "null"])
  const condition = await propose("facts { b = ctx.maybe is ^ }")
  expect(condition.labels).toEqual(["Option.None", "Option.Some", "_"])
  expect(condition.apply("Option.Some")).toBe(condition.marked.replace("^", "Option.Some(_)"))
  const fragment = "initial A state A { on GO -> match route { Stage.Waiting => A | ^ => A } }"
  const bare =
    "machine Test { data Stage { Waiting Accepted(n:number) } events { GO } ruleset route -> Stage { _ => Stage.Waiting } "
  const inserted = (await propose(fragment, {}, bare)).apply("Stage.Accepted")
  const doc = await parse(inserted, {
    validation: true,
    documentUri: "file:///branch-proof/model.sc",
  })
  expect(doc.diagnostics?.map((d) => d.message)).toEqual([])
})
test("only the optional arm head uses unqualified Some/None, record patterns use feasible fields", async () => {
  const rule = (body: string) =>
    propose("ruleset read(event: Option<GO | BACK>, policy: Parcel) { " + body + " }")
  const head = await rule("^")
  expect(head.labels).toEqual(["None", "Some"])
  expect(head.apply("Some")).toBe(head.marked.replace("^", "Some(_)"))
  expect((await rule("Some(payload) => true | ^")).labels).toEqual(["None"])
  expect((await rule("Some(payload) if false => true | ^")).labels).toEqual(["None", "Some"])
  expect((await rule("Some(^) => true | None => false")).labels).toEqual(["_", "event", "{}"])
  expect((await rule("Some({^}) => true | None => false")).labels).toEqual(["a", "b", "box", "id"])
  expect((await rule("Some({a, ^}) => true | None => false")).labels).toEqual(["box", "id"])
  expect((await rule("Some({^, b}) => true | None => false")).labels).toEqual(["box", "id"])
  expect(
    (await rule("Some({ box: { destination: { ^ } } }) => true | None => false")).labels,
  ).toEqual(["city", "note", "zip"])
  expect(
    (await rule("Some(event) if event.box is { code, ^ } => true | None => false")).labels,
  ).toEqual(["destination"])
  expect((await propose("guards { allow(p: Parcel) { p is {^} } }")).labels).toEqual([
    "code",
    "destination",
  ])
  expect((await propose("predicate allow(p: Parcel) { p is ^ }")).labels).toEqual(["_", "{}"])
})

test("choice selectors respect event provenance, fallback coverage and current-machine scope", async () => {
  const extra = `ruleset byGo(event: GO) { _ => true }
    ruleset other(event: BACK){ _=> false }
    ruleset opt(event: Option<GO>) { Some(_) => true | None => false }
    ruleset partial { ctx.phase is Stage.Waiting => true } `
  const go = await propose(
    extra + "initial A state A { on GO -> C } choice C { match ^ { _ => A } }",
  )
  expect(go.labels).toEqual(["byGo", "ctx", "opt", "route"])
  expect(go.apply("byGo")).toBe(go.marked.replace("^", "byGo(event)"))
  expect(go.apply("opt")).toBe(go.marked.replace("^", "opt(Option.Some(event))"))
  const init = await propose(extra + "initial C choice C { match ^ { _ => End } } final End")
  expect(init.labels).toEqual(["ctx", "opt", "route"])
  expect(init.apply("opt")).toBe(init.marked.replace("^", "opt(Option.None)"))
  const typed = await propose("choice C {match ro^ { _=>End }}")
  expect(typed.labels).toEqual(["route"])
})
test("optional arms and conditional slots never suggest illegal keywords", async () => {
  const opt = (arms: string) => propose("ruleset r(event: Option<GO>) { " + arms + " }")
  expect((await opt("None ^ => true | Some(_) => false")).labels).not.toContain("if")
  expect((await opt("Some(event) ^ => true | None => false")).labels).toContain("if")
  expect((await opt("Option.^ => 0 | None => 0")).labels).toEqual([])
  expect(
    (await opt("Some({box}) if box is ^ => true | Some(_) => false | None => false")).labels,
  ).toEqual(["_", "{}"])
  expect((await propose("ruleset r(event: Option<GO>) strategy count { ^ }")).labels).toEqual([
    "None",
    "Some",
  ])
  expect(
    (await propose("ruleset r(event: Option<GO>) strategy count { Some(_) | ^ }")).labels,
  ).toEqual(["None", "Some"])
})

test("on and event domains exclude already listed events on either side of the edit", async () => {
  for (const site of [
    "state A {on GO | ^ | BACK -> A}",
    "state A {on ^ | GO | BACK -> A}",
    "ruleset r(event: GO | ^ | BACK) { _=>1 }",
    "ruleset r(event: ^ | GO | BACK) { _=>1 }",
    "facts(event: GO | ^ | BACK) { x=true }",
    "facts(event: Option<GO | ^ | BACK>) { x=true }",
  ]) {
    const { labels, marked, apply } = await propose(site)
    expect(labels, site).toEqual(["TICK"])
    expect(apply("TICK")).toBe(marked.replace("^", "TICK"))
  }
  const part = await propose("state A { on GO | T^wrong | BACK -> A }")
  expect(part.labels).toEqual(["TICK"])
  expect(part.apply("TICK")).toBe(part.marked.replace("T^wrong", "TICK"))
  expect((await propose("state A {on ^ -> A}")).labels).toEqual(["BACK", "GO", "TICK"])
  expect((await propose("ruleset r(event: Option<^>) { }")).labels).toEqual(["BACK", "GO", "TICK"])
  expect((await propose("facts(event: ^){x=true}")).labels).toEqual([
    "BACK",
    "GO",
    "Option",
    "TICK",
  ])
  const option = "events { Option } "
  const disambiguated = await propose(option + "facts(event: ^){x=true}")
  expect(disambiguated.apply("Option")).toBe(disambiguated.marked.replace("^", "Option"))
  expect(disambiguated.apply("Option<…>")).toBe(disambiguated.marked.replace("^", "Option<"))
  expect(disambiguated.labels).toEqual(["BACK", "GO", "Option", "Option<…>", "TICK"])
  expect((await propose(option + "ruleset r(event: Option<^>) { }")).labels).toEqual([
    "BACK",
    "GO",
    "Option",
    "TICK",
  ])
})

const actionHeader = `machine Sender {
  events { GO STOP }
  internalEvents { TICK TickAgain }
  emitted { PAID REFUSED }
  actions { raise emit log(n: number) TICK PAID }
  initial A
`
test("raise and emit select disjoint event namespaces, including after recovery and comments", async () => {
  const ask = (site: string) => propose("state A { " + site + " }", {}, actionHeader)
  for (const site of [
    "on GO / raise ^",
    "entry raise /* internal */ ^",
    "exit raise T^",
    "on GO / log(1), raise ^\n on STOP -> A",
  ]) {
    const { labels, marked, apply } = await ask(site)
    expect(labels, site).toEqual(["TICK", "TickAgain"])
    expect(apply("TICK")).toBe(marked.replace(/T?\^/, "TICK"))
  }
  for (const site of [
    "on GO / emit ^",
    "entry emit ^",
    "exit emit /* recipient */ ^",
    "on GO / log(1), emit ^",
  ]) {
    const { labels, marked, apply } = await ask(site)
    expect(labels, site).toEqual(["PAID", "REFUSED"])
    expect(apply("PAID")).toBe(marked.replace("^", "PAID"))
  }
  const partial = await ask("on GO / emit RE^typo")
  expect(partial.labels).toEqual(["REFUSED"])
  expect(partial.apply("REFUSED")).toBe(partial.marked.replace("RE^typo", "REFUSED"))
  for (const site of [
    "on GO / raise TICK ^",
    "on GO / log(1) ^",
    "on GO / raise\n ^",
    "on GO / emit\n ^",
  ]) {
    const { labels } = await ask(site)
    expect(labels, site).toContain("on")
    expect(labels, site).not.toContain("TICK")
    expect(labels, site).not.toContain("PAID")
  }
})
test("no-argument host actions and event verbs are unambiguous edits and link to different declarations", async () => {
  const query = await propose("state A { on GO / ^ }", {}, actionHeader)
  expect(query.labels).toEqual([
    "PAID",
    "TICK",
    "emit",
    "emit PAID",
    "emit REFUSED",
    "log",
    "raise",
    "raise TICK",
    "raise TickAgain",
  ])
  for (const [label, kind, name] of [
    ["raise TICK", "raise", "TICK"],
    ["emit PAID", "emit", "PAID"],
    ["raise", "", "raise"],
    ["emit", "", "emit"],
    ["TICK", "", "TICK"],
    ["PAID", "", "PAID"],
  ] as const) {
    const text = query.apply(label)
    expect(text).toBe(query.marked.replace("^", label))
    const doc = await parse(text, {
      validation: true,
      documentUri: "file:///dispatch-" + ++serial + "/sender.sc",
    })
    expect(doc.diagnostics?.filter((d) => d.severity === 1).map((d) => d.message)).toEqual([])
    const first = doc.parseResult.value.machines[0]!.states[0]!
    assert(first.$type === "CompoundState")
    const edge = first.transitions[0]!
    assert(edge.$type === "EventTransition" && edge.body.$type === "DirectTransitionBody")
    const action = edge.body.actions[0]!
    expect(action.kind ?? "").toBe(kind)
    expect(action.action.ref?.$type).toBe(kind ? "EventDecl" : "ActionDecl")
    expect(action.action.ref?.name).toBe(name)
  }
})

test("incomplete dispatch arguments retain their enclosing transition and local pattern bindings", async () => {
  for (const site of [
    "state A { on GO / raise SEND(event.box.destination.^) }",
    "state A { on GO / raise SEND(event.box.destination.^",
    "state A { on GO / emit Sent(event.id, ctx.order.destination. /* slot */ ^) }",
    "state A(p: Box) { on GO -> match route { Stage.Waiting => B / emit Sent(1, input.p.destination.^) } }",
    "state A { on GO -> match route { Stage.Accepted(v) => B / emit Sent(1, v.destination.^) } }",
    "state A { invoke load { onDone -> match event.output { Result.Ok(Stage.Accepted(v)) => B / emit Sent(1, v.destination.^) } } }",
  ]) {
    const { labels, marked, apply } = await propose(
      "internalEvents { SEND(x:unknown) } emitted { Sent(id:number,x:unknown) } " + site,
    )
    expect(labels, site).toEqual(["city", "note", "zip"])
    expect(apply("city")).toBe(marked.replace("^", "city"))
  }
  expect((await propose("state A {on GO / raise TICK(event.nope.^) }")).labels).toEqual([])
})

test("partially typed dispatch arguments replace the whole current segment during recovery", async () => {
  const dispatch = (site: string) =>
    propose(
      "internalEvents { SEND(x:unknown) } emitted { Sent(x:unknown) } state A { on GO / " + site,
    )
  for (const prefix of ["raise SEND(", "emit Sent("]) {
    for (const end of ["", "typo", ") }", "typo) }"]) {
      const path = await dispatch(prefix + "event.box.destination.ci^" + end)
      expect(path.labels, path.marked).toContain("city")
      expect(path.apply("city")).toBe(path.marked.replace(/ci\^(typo)?/, "city"))
      const root = await dispatch(prefix + "ev^" + end)
      expect(root.labels, root.marked).toContain("event")
      expect(root.apply("event")).toBe(root.marked.replace(/ev\^(typo)?/, "event"))
    }
    const following = await dispatch(prefix + "ev^typo.box.destination.city) }")
    expect(following.apply("event")).toBe(following.marked.replace("ev^typo", "event"))
  }
  const branch = await propose(
    "emitted { Sent(x:unknown) } state A { on GO -> match route { Stage.Accepted(p) => A / emit Sent(p.destination.ci^typo",
  )
  expect(branch.apply("city")).toBe(branch.marked.replace("ci^typo", "city"))
})

test("a positive event tag in a pattern guard can prove later event reads on the same rule arm", async () => {
  const arm = (body: string) =>
    propose(
      "ruleset check(event: GO | BACK) { ctx.phase is Stage.Accepted(p) if " + body + " _ => 0 }",
    )
  expect((await arm('event.type == "GO" => event.^')).labels).toEqual(["a", "box", "id", "type"])
  expect((await arm('event.type == "GO" and event.a.^ => 1')).labels).toEqual([
    "city",
    "note",
    "zip",
  ])
  expect((await arm('event.type == "GO" or event.^ => 1')).labels).toEqual(["box", "id", "type"])
  expect((await arm('not (event.type == "GO") => event.^')).labels).toEqual(["box", "id", "type"])
})

test("event arguments admit only the declared event form before the business argument", async () => {
  const block = `ruleset simple(event: GO, p: Parcel) { _ => true }
    ruleset safe(event: Option<GO>) { Some(_) => true | None => false }
  `
  const offer = (site: string) => propose(block + "initial A state A { " + site + " }")
  const guard = (call: string) => offer("on GO [ruleset " + call + "] -> A")
  expect((await guard("simple(^)")).labels).toEqual(["event"])
  expect((await offer("on GO -> match simple(^) { _=>A }")).labels).toEqual(["event"])
  expect((await guard("simple(event, ctx.order.^)")).labels).toEqual(["code", "destination"])
  expect((await guard("simple(event, ^)")).labels).toEqual(
    expect.arrayContaining(["ctx", "event", "known"]),
  )
  const optional = await guard("safe(^)")
  expect(optional.labels).toEqual(["Option.None", "Option.Some"])
  expect(optional.apply("Option.Some")).toEqual(optional.marked.replace("^", "Option.Some(event)"))
  const qualified = await guard("safe(Option.So^)")
  expect(qualified.apply("Some")).toBe(qualified.marked.replace("So^", "Some(event)"))
  expect((await guard("safe(Option.Some(^))")).labels).toEqual(["event"])
  expect((await guard("safe(Option.Some(event)^)")).labels).not.toContain("event")
  expect((await guard("safe(Option.Some(event) ^)")).labels).not.toContain("event")
  expect((await guard("safe(Option.Some(ev^))")).labels).toEqual(["event"])
  expect((await offer("after 3s [ruleset safe(^)] -> A")).labels).toEqual(["Option.None"])
  expect((await offer("after 3s [ruleset safe(Option.^)] -> A")).labels).toEqual(["None"])
})

test("only grammar-legal keys, types and tags are proposed in the receiving slot", async () => {
  const keys =
    'context { obj: Record<"type" | "if" | "on" | "facts" | "state" | "a-b" | "x", string> } '
  expect((await propose(keys + "facts { x=ctx.obj.^ }")).labels).toEqual([
    "facts",
    "if",
    "type",
    "x",
  ])
  expect((await propose(keys + "facts { x=ctx.obj is {^} }")).labels).toEqual(["if", "x"])
  expect((await propose("state A { on GO -> match route { Other.^ => A } }")).labels).toEqual([])
  expect(
    (await propose("state A { on GO -> match route { Stage.Waiting => A | Stage.^ => A } }"))
      .labels,
  ).toEqual(["Accepted"])
  expect((await propose("guards { ok(value:unknown) { value is ^ } }")).labels).toEqual(
    expect.arrayContaining(["string", "boolean", "number"]),
  )
  for (const type of ["any", "unknown"]) {
    const matches = (target: string) => propose(`predicate p(v:${type}) { v is ${target}^ }`)
    expect((await matches("")).labels).not.toContain("Stage.Waiting")
    expect((await matches("Stage.")).labels).toEqual(["Accepted", "Waiting"])
    expect((await matches("Option.")).labels).toEqual(["None", "Some"])
  }
  for (const slot of ["ruleset ^", "predicate ^", "guards { ^ }", "events { ^ }"]) {
    const { labels } = await propose(slot)
    expect(labels, slot).not.toContain("guard")
    expect(labels, slot).not.toContain("first")
  }
})

test("recovered dispatch arguments keep the original match arm's value scope", async () => {
  const { labels } = await propose(
    "emitted { Value(x:Box) } state A {on GO -> match route { Stage.Accepted(p) => A / emit Value(^) } }",
  )
  expect(labels).toEqual(expect.arrayContaining(["ctx", "event", "facts", "p", "known"]))
  expect(labels).not.toContain("_")
  expect(labels).not.toContain("Stage.Waiting")
})

test("copied facts project the consumer's event domain and keep branch proofs local", async () => {
  const facts = "facts(event: GO | BACK) { raw=event copy=facts.raw } "
  const fields = async (body: string) => (await propose(facts + body)).labels
  const go = ["a", "box", "id", "type"]
  const common = ["box", "id", "type"]
  expect(await fields("ruleset r(event: GO) { _ => facts.copy.^ }")).toEqual(go)
  expect(await fields("facts(event: GO) { narrow=facts.copy.^ }")).toEqual(go)
  expect(await fields("ruleset r(event: GO | BACK) { _ => facts.copy.^ }")).toEqual(common)
  expect(
    await fields('ruleset r(event: GO | BACK) { event.type == "GO" => facts.copy.^ _ => 0 }'),
  ).toEqual(go)
  expect(
    await fields('ruleset r(event: GO | BACK) { event.type == "GO" => 0 _ => facts.copy.^ }'),
  ).toEqual(common)
  expect(await fields("state A { on GO -> match route { _=>A / log(facts.copy.^) } }")).toEqual(go)
  expect(
    await fields("state A { on GO | BACK -> match route { _=>A / log(facts.copy.^) } }"),
  ).toEqual(common)
  expect(await fields("ruleset r(event: GO) { _ => facts.copy.a.^ }")).toEqual([
    "city",
    "note",
    "zip",
  ])
  expect(await fields("ruleset r(event: BACK) { _ => facts.copy.a.^ }")).toEqual([])
  expect(await fields("ruleset absent { _ => facts.copy.^ }")).toEqual([])
})

test("choice arms keep the event-independent scope even for all-business entries", async () => {
  const inspect = (triggers: string, field = "event.^") =>
    propose(
      "initial A state A { " +
        triggers +
        " } choice C { match route { Stage.Waiting if " +
        field +
        " => End | _ => End } } final End",
    )
  for (const triggers of [
    "on GO -> C",
    "on GO | BACK -> C",
    "after 1s -> C on GO -> C",
    "on GO -> End",
  ])
    expect((await inspect(triggers)).labels, triggers).toEqual(["type"])
  expect((await inspect("on GO -> C on BACK -> C", "event.box.destination.^")).labels).toEqual([])
  const selector = await propose(
    "ruleset select(key: number) { _ => true } initial A state A { on GO | BACK -> C } choice C { match select(event.^) { _ => End } } final End",
  )
  expect(selector.labels).toEqual(["box", "id", "type"])
  const shadow = await propose(
    "initial A state A { on GO -> C } choice C { match route { Stage.Accepted(event) if event.^ => End | _ => End } } final End",
  )
  expect(shadow.labels).toEqual(["code", "destination"])
})
