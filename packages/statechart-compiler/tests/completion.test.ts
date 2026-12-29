import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"

const { Statechart } = createStatechartServices(EmptyFileSystem)
const parse = parseHelper<Model>(Statechart)

test("business parameter completion follows named record aliases during a dot edit", async () => {
  const rule = "ruleset r(policy: Policy) { _ => policy.^ }"
  expect(await complete(`type Policy = { limit: number } ${rule}`)).toEqual(["limit"])
  expect(
    await complete(rule, {
      "types.sc": "type Policy = Settings type Settings = { limit: number }",
    }),
  ).toEqual(["limit"])
})

test("a dot edit does not resolve ambiguous, broken or out-of-scope aliases", async () => {
  const rule = "ruleset r(policy: Policy) { _ => policy.^ }"
  const alias = "type Policy = { hidden: number }"
  expect(await complete(rule, { "a.sc": alias, "b.sc": alias })).toEqual([])
  expect(
    await complete(rule, {
      "broken.sc": alias + " machine Broken {",
      "elsewhere/types.sc": alias,
      "other.sc": `machine OtherOwner { ${alias} }`,
    }),
  ).toEqual([])
  // The sibling's unresolved reference must not bind back into this buffer.
  expect(
    await complete(`type Local = { hidden: number } ${rule}`, {
      "types.sc": "type Policy = Local",
    }),
  ).toEqual([])
})

test("guard completion resolves named boolean results in sibling declarations", async () => {
  const fragment = `ruleset allow -> Flag { _ => true }
    ruleset ready(flag: Flag) { _ => flag }
    state S { on GO [ruleset ^] -> S }`
  expect(await complete(fragment, { "flags.sc": "type Flag = boolean" })).toEqual([
    "allow",
    "ready",
  ])
  expect(await complete(fragment, { "flags.sc": "type Flag = string" })).toEqual([])
})

test("business parameters complete in rules but uncomputed facts are not arguments", async () => {
  expect(
    await complete("ruleset r(opts: { limit: number, name: string }) { _ => opts.^ }"),
  ).toEqual(["limit", "name"])
  expect(await complete("ruleset r(opts: string) { _ => op^ }")).toContain("opts")
  expect(
    await complete(
      "ruleset r(n:number) { _ => n } state A { on GO -> match r(facts.^) { _ => A } }",
    ),
  ).toEqual([])
  expect(
    await complete(
      "ruleset r(n:number) { _ => n } initial A state A { on GO | NEXT -> C } choice C { match r(event.^) { _ => A } }",
    ),
  ).toEqual(["id", "type"])
  const guard = "[ruleset eligible(event.^)] -> End"
  for (const [body, fields] of [
    [`after 1s ${guard}`, []],
    [`invoke load { onDone ${guard} }`, ["output"]],
    [`invoke load { onError ${guard} }`, ["error"]],
  ] as const)
    expect(
      await complete(`ruleset eligible(n:unknown) { _ => true } state A { ${body} } final End`),
    ).toEqual(fields)
})
let moduleId = 0

async function complete(
  fragment: string,
  siblings: Record<string, string> = {},
  withDetails = false,
) {
  const dir = `file:///completion-${++moduleId}/`
  for (const [file, source] of Object.entries(siblings))
    await parse(source, { documentUri: dir + file })
  const marked = `machine Other {
      type Secret = string
      context { foreign: number }
      events { GO(foreign: number) }
      facts { foreign = true }
      delays { foreign }
    }
    machine M {
      data Tone { Bright Dark }
      input { seed: number }
      context { level: number input: number }
      events { GO(n: number, id: string) STOP }
      internalEvents { NEXT(id: string, ok: boolean) }
      emitted { SENT(hidden: string) }
      actions { log(value: unknown) }
      actors { load: Tone }
      guards { check(x: unknown) }
      delays { retry }
      facts { ready = true high = ctx.level > 5 }
      ruleset route -> Tone { _ => Tone.Bright }
      ${fragment}
    }`
  const doc = await parse(marked.replace("^", ""), { documentUri: dir + "model.sc" })
  const list = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(marked.indexOf("^")),
  })
  return list!.items
    .map(({ label, textEdit, detail }) => {
      assert(textEdit && "range" in textEdit)
      expect(TextDocument.applyEdits(doc.textDocument, [textEdit])).toBe(
        marked.replace(/\w*\^/, detail === "Some(pattern)" ? "Some(_)" : label),
      )
      return withDetails ? label + ":" + detail : label
    })
    .sort()
}

test("guard defaults complete parameters, ctx and predicates without ambient events or facts", async () => {
  const body = (text: string) => `predicate enough(n: number) { n > 0 }
    guards { accept(packet: { size: number }) { ${text} } }`
  expect(await complete(body("ctx.^"))).toEqual(["input", "level"])
  expect(await complete(body("packet.^"))).toEqual(["size"])
  expect(await complete(body("event.^"))).toEqual([])
  expect(await complete(body("facts.^"))).toEqual([])
  expect(await complete(body("input.^"))).toEqual([])
  const names = await complete(body("^"))
  expect(names).toEqual(expect.arrayContaining(["ctx", "enough", "packet", "not", "true", "false"]))
  for (const invalid of [
    "check",
    "route",
    "toBe",
    "event",
    "input",
    "facts",
    "timeout",
    "first",
    "collect",
    "sum",
    "max",
    "count",
    "requires",
  ])
    expect(names).not.toContain(invalid)
  expect(await complete("guards { local(event: boolean) { ^ } }")).toContain("event")
  const local = (expr: string) =>
    `guards { local(v: Option<boolean>) { v is Option.Some(count) ${expr} } }`
  expect(await complete(local("if ^"))).toContain("count")
  expect(await complete(local("if not ^"))).toContain("count")
  expect(await complete(local("and ^"))).not.toContain("count")
  expect(await complete("guards { local(event: { localFlag: boolean }) { event.^ } }")).toEqual([
    "localFlag",
  ])
})

test("a local name hides the same predicate in a guard default", async () => {
  const details = async (decl: string) =>
    (await complete(`predicate readyNow(n: number) { n > 0 } guards { ${decl} }`, {}, true)).filter(
      (s) => s.startsWith("readyNow:"),
    )
  expect(await details("local(readyNow: boolean) { ^ }")).toEqual(["readyNow:Guard parameter"])
  expect(await details("local(v: Option<boolean>) { v is Option.Some(readyNow) if ^ }")).toEqual([
    "readyNow:Pattern binding",
  ])
  expect(await details("local(v: Option<boolean>) { v is Option.Some(readyNow) and ^ }")).toEqual([
    "readyNow:Predicate",
  ])
})

test("member edits replace only the segment and keep contextual names", async () => {
  expect(await complete("facts { x = ctx. /* note */ ^ }")).toEqual(["input", "level"])
  expect(await complete("facts { x = ctx.^ }")).toEqual(["input", "level"])
  expect(await complete("facts { x = ctx /* note */ .le^ }")).toEqual(["level"])
  expect(await complete("state A { on GO / log(ctx.^")).toEqual(["input", "level"])
  expect(await complete("choice Pick { match ctx.^ { _ => End } }")).toEqual(["input", "level"])
  expect(await complete("facts { x = ctx.level.^ }")).toEqual([])
  expect(await complete("facts { x = ctx.level.deep ^ }")).toContain("and")
  expect(await complete('facts { x = "ctx.^" }')).toEqual([])
  expect(await complete("facts { x = ctx. /* ^ */ }")).toEqual([])
})

test("input, context and facts observe static, state and rule boundaries", async () => {
  expect(await complete("context { other: number = input.^ }")).toEqual(["seed"])
  expect(await complete("context { other: number = ctx.^ }")).toEqual([])
  expect(await complete("initial A(ctx.^) state A(n: number)")).toEqual([])
  expect(await complete("state A(n: number) { entry log(input.^) }")).toEqual(["n"])
  expect(await complete("state A(n: number) { state B { entry log(input.^) } }")).toEqual([])
  expect(await complete("facts { twice = facts.x x = facts.^ }")).toEqual(["high", "ready"])
  expect(await complete("ruleset r -> boolean { _ => facts.^ }")).toEqual(["high", "ready"])
  expect(await complete("state A { on GO / log(facts.^) }")).toEqual([])
  expect(await complete("state A { on GO -> match route { _ => B / log(facts.^) } }")).toEqual([
    "high",
    "ready",
  ])
})

test("event payloads follow the trigger including internal and multiple events", async () => {
  expect(await complete("state A { on GO / log(event.^) }")).toEqual(["id", "n", "type"])
  expect(await complete("state A { on GO | NEXT [guard check(event.^)] -> B }")).toEqual([
    "id",
    "type",
  ])
  expect(
    await complete("state A { on GO | STOP -> match route { _ => B / log(event.^) } }"),
  ).toEqual(["type"])
  expect(await complete("state A { on GO | UNKNOWN / log(event.^) }")).toEqual(["type"])
  expect(await complete("state A { on GO | / log(event.^) }")).toEqual(["type"])
  expect(await complete("facts { x = event.^ }")).toEqual([])
  expect(await complete("facts(event: GO) { x = event.^ }")).toEqual(["id", "n", "type"])
  expect(
    await complete("ruleset pick(event: GO | NEXT) -> boolean { event.^ => true _ => false }"),
  ).toEqual(["id", "type"])
  expect(await complete("facts(event: GO | ^) { x = true }")).toEqual(["NEXT", "STOP"])
  expect(
    await complete("facts(event: GO) { x = true } ruleset pick -> boolean { _ => facts.^ }"),
  ).toEqual(["high", "ready"])
  expect(await complete("state A { entry log(event.^) }")).toEqual(["type"])
  expect(await complete("state A { after 1s / log(event.^) }")).toEqual(["type"])
  expect(await complete("state A { onDone / log(event.^) }")).toEqual(["type"])
  expect(await complete("state A { invoke load { onDone / log(event.^) } }")).toEqual([
    "output",
    "type",
  ])
  expect(await complete("state A { invoke load { onError / log(event.^) } }")).toEqual([
    "error",
    "type",
  ])
  expect(await complete("state A { invoke x: Other { onDone / log(event.^) } }")).toEqual(["type"])
  expect(await complete("final End output event.^")).toEqual([])
})

test("shadowed roots and protected paths do not leak machine members", async () => {
  expect(await complete("ruleset r -> number { ctx.input is Option.Some(ctx) => ctx.^ }")).toEqual(
    [],
  )
  expect(
    await complete("state A { on GO -> match route { Option.Some(event) => B / log(event.^) } }"),
  ).toEqual([])
  expect(await complete("context { prototype: number } facts { x = ctx.^ }")).toEqual([
    "input",
    "level",
  ])
})

test("named delays and explicit constructor paths use the current machine", async () => {
  expect(await complete("state A { after ^ -> B }")).toEqual(["retry"])
  expect(await complete("state A { timeout ret^ -> B }")).toEqual(["retry"])
  expect(await complete("state A { on GO -> match route { Tone.^ => B } }")).toEqual([
    "Bright",
    "Dark",
  ])
  expect(await complete("facts { x = Option.S^ }")).toEqual(["Some"])
})

test("type, service, child and variant completions respect directory boundaries during recovery", async () => {
  const siblings = {
    "types.sc":
      "data Ticket { Open Closed } services { Store Audit } machine Child { output: string }",
    "nested/hidden.sc": "type Trouble = number services { Missing } machine Lost {}",
    "broken.sc": "type Truncated = string machine Broken {",
  }
  expect(await complete("type T = Ti^", siblings)).toEqual(["Ticket"])
  const types = await complete("type T = ^", siblings)
  expect(types).toEqual(expect.arrayContaining(["string", "Option", "Ticket", "Tone", "null"]))
  for (const name of ["Secret", "Trouble", "Truncated", "Child", "Audit", "input"])
    expect(types).not.toContain(name)
  expect(await complete("actions { save requires ^ }", siblings)).toEqual(["Audit", "Store"])
  expect(await complete("actors { save: number requires Audit, ^ }", siblings)).toEqual(["Store"])
  expect(await complete("state A { invoke job: ^ {} }", siblings)).toEqual(["Child", "Other"])
  expect(await complete("state A { invoke job: Ch^ {} }", siblings)).toEqual(["Child"])
  expect(
    await complete("state A { invoke job: Child { onDone / log(event.^) } }", siblings),
  ).toEqual(["output", "type"])
  expect(await complete("facts { x = Ticket.^ }", siblings)).toEqual(["Closed", "Open"])
  expect(await complete("state A { invoke job: Child { onDone -> match ^ } }", siblings)).toEqual([
    "event.output",
  ])
  expect(
    await complete("state A { invoke job: ^ {} }", {
      ...siblings,
      "duplicate.sc": "machine Child {}",
    }),
  ).toEqual(["Other"])
})

test("advertises the dot trigger and keeps insert/replace edits inside the member", async () => {
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  const server = await shared.lsp.LanguageServer.initialize({
    processId: null,
    rootUri: null,
    capabilities: {
      textDocument: { completion: { completionItem: { insertReplaceSupport: true } } },
    },
  })
  expect(server.capabilities.completionProvider?.triggerCharacters).toContain(".")
  const source = "machine M { context { level: number } facts { x = ctx.letypo } }"
  const doc = await parseHelper<Model>(Statechart)(source)
  const start = source.indexOf("letypo")
  const list = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
    textDocument: { uri: doc.uri.toString() },
    position: doc.textDocument.positionAt(start + 2),
  })
  const edit = list?.items.find((item) => item.label === "level")?.textEdit
  assert(edit && "insert" in edit)
  expect(doc.textDocument.getText(edit.insert)).toBe("le")
  expect(doc.textDocument.getText(edit.replace)).toBe("letypo")
  expect(edit.newText).toBe("level")

  // Parser recovery can attach a second dot as the "tail" of ctx.
  const nested = "machine M { context { user: { id: string } } facts { x = ctx..id } }"
  const broken = await parseHelper<Model>(Statechart)(nested)
  const result = await Statechart.lsp.CompletionProvider!.getCompletion(broken, {
    textDocument: { uri: broken.uri.toString() },
    position: broken.textDocument.positionAt(nested.indexOf("..") + 1),
  })
  const member = result?.items.find((item) => item.label === "user")?.textEdit
  assert(member && "insert" in member)
  for (const range of [member.insert, member.replace]) {
    expect(TextDocument.applyEdits(broken.textDocument, [{ range, newText: member.newText }])).toBe(
      nested.replace("..", ".user."),
    )
  }
})
test("optional event slots offer only event names, arm heads and visible fields", async () => {
  expect(await complete("ruleset r(event: ^) { }")).toEqual(["GO", "NEXT", "Option", "STOP"])
  expect(await complete("ruleset r(event: Option<GO | ^>) { }")).toEqual(["NEXT", "STOP"])
  const r = (arms: string) => `ruleset r(event: Option<GO | NEXT>) { ${arms} }`
  expect(await complete(r("^"))).toEqual(["None", "Some"])
  expect(await complete(r("None => true | ^"))).toEqual(["Some"])
  expect(await complete(r("So^"))).toEqual(["Some"])
  expect(await complete(r("Some(payload) if ^ => true"))).toContain("payload")
  expect(await complete(r("Some(payload) => ^"))).toContain("payload")
  expect(await complete(r("Some(payload) => payload.^"))).toEqual(["id", "type"])
  expect(await complete(r("Some(event) if event.^ => true"))).toEqual(["id", "type"])
  expect(await complete(r("Some(_) => event.^"))).toEqual(["_adt", "_tag"])
  const blocks = "facts(event: GO | NEXT) { raw = 1 } facts(event: Option<GO | NEXT>) { opt = 1 } "
  expect(await complete(blocks + r("Some(_) => facts.^"))).toEqual(["high", "opt", "ready"])
  expect(await complete(blocks + "ruleset r(event: GO) { _ => facts.^ }")).toEqual([
    "high",
    "raw",
    "ready",
  ])
})
