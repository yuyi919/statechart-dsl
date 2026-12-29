import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { compileModuleIR, createStatechartServices, type Model } from "../src/index.js"
import {
  compileStatechartSourceToMermaid,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"

function sample(body: string, events = "A(n:number) B(n:number)") {
  return `machine M {
  events { ${events} }
  guards { positive(n:number) }
  actions { log(n:number) }
  context { last:number=0 }
  facts(event: A | B) { copied = event.n }
  ruleset valid(event: A | B) -> boolean { facts.copied > 0 => true | _ => false }
  initial S
  state S { ${body} }
  state T(n:number) { on A -> End }
  final End
 }`
}
async function errors(source: string) {
  return (await validateStatechartSource(source)).diagnostics.filter((d) => d.severity === "error")
}

test("ordered IR expansion keeps each trigger, including a match and an internal command", async () => {
  const source = sample(`on B [guard positive(event.n)] / log(1)
 on A | B [ruleset valid(event) and guard positive(event.n)] -> T(event.n) assign {last=event.n}
 on A | B | INTERNAL -> match valid(event) { true => T(facts.copied) | false => End }`)
    .replaceAll("(event: A | B)", "(event: A | B | INTERNAL)")
    .replace("initial S", "internalEvents { INTERNAL(n:number) } initial S")
  const doc = await parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(
    source,
    { validation: true },
  )
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const edges = compileModuleIR(doc.parseResult.value).machines[0]!.states[0]!.transitions
  expect(edges.map((e) => [e.kind, "event" in e && e.event])).toEqual([
    ["event", "B"],
    ["event", "A"],
    ["event", "B"],
    ["match", "A"],
    ["match", "B"],
    ["match", "INTERNAL"],
  ])
  const { mermaid } = await compileStatechartSourceToMermaid(source)
  for (const name of ["A", "B", "internal INTERNAL"])
    expect(mermaid).toContain(name + " [valid(event) =>")
})
test("structure exposes all simple events", async () => {
  const { machines } = await outlineStatechartSource(
    "machine Gates { events { A B } initial S state S {on A | B -> End} final End }",
  )
  expect(machines[0]?.structure).toMatchObject({
    dataOnly: true,
    definition: {
      states: { S: { on: { A: { target: "#Gates.End" }, B: { target: "#Gates.End" } } } },
    },
  })
})
test.each([
  "on A | B [guard positive(event.n)] -> End",
  "on A | B / log(event.n)",
  "on A | B -> T(event.n)",
  "on B | A assign { last=event.n }",
  "on A | B -> match valid(event) { _ => T(facts.copied) }",
])("checks every required slot for %s", async (body) => {
  expect(await errors(sample(body))).toEqual([])
  for (const events of ["A(n:number) B", "A(n:number) B(n:string)"]) {
    const invalid = sample(body, events).replace(
      "facts.copied > 0 => true | _ => false",
      "_ => true",
    )
    expect(await errors(invalid)).toMatchObject([expect.objectContaining({ severity: "error" })])
  }
})
test("shared guards see per-event missing results, never another branch's proof", async () => {
  const source = sample(
    "on A | B [guard positive(1) and !ruleset valid(event)] -> End",
    "A(n:boolean) B",
  ).replace("facts.copied > 0 => true | _ => false", "_ => facts.copied")
  expect(await errors(source)).toMatchObject([{ code: "missing-guard-event-field" }])
  expect(
    await errors(
      source.replace("_ => facts.copied", 'event.type == "A" => facts.copied | _ => false'),
    ),
  ).toEqual([])
})
test("shared duplicate and shadow diagnostics point to the offending name", async () => {
  for (const [edge, name] of [
    ["on A | B | A [guard positive(1)] -> End", "A"],
    ["on B -> End on A | B -> End", "B"],
  ] as const) {
    const source = sample(edge)
    const problems = await errors(source)
    expect(problems).toHaveLength(1)
    const diag = problems[0]!
    expect(diag.message).toMatch(/Duplicate/)
    const line = source.split("\n")[diag.line - 1]!
    expect(line.slice(diag.column - 1, diag.endColumn - 1)).toBe(name)
    expect(diag.column - 1).toBe(line.lastIndexOf(name))
  }
})

test("shared sites keep one diagnostic even when multiple triggers have the same problem", async () => {
  const input = sample("on A | B assign {last=event.n} / log(ctx.last)")
  const diagnostics = (await validateStatechartSource(input)).diagnostics
  expect(diagnostics.filter((d) => d.message.includes("old value"))).toHaveLength(1)
  expect(await errors(sample("on A | B / log(event.missing)"))).toHaveLength(1)
  expect(await errors(sample("on A | B / log(event.n)", "A(n:string) B(n:string)"))).toMatchObject([
    { code: "incompatible-comparison" }, // facts.copied > 0
    { message: expect.stringMatching(/event.n.*not assignable.*number/) },
  ])
})

test("optional nested fields cannot pass a required slot on either spelling of the list", async () => {
  for (const trigger of ["A | B", "B | A"]) {
    const source = `type Payload = { n?: number }
    machine M {
      events { A(item: {n:number}) B(item: Payload) }
      actions { log(n:number) }
      initial S state S { on ${trigger} / log(event.item.n) }
    }`
    expect(await errors(source)).toMatchObject([{ message: expect.stringMatching(/undefined/) }])
    expect(await errors(source.replace("n?:", "n:"))).toEqual([])
    expect(await errors(source.replace("n?: number", "n: string"))).toHaveLength(1)
  }
})
