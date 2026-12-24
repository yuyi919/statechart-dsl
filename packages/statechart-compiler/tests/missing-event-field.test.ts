import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { Diagnostic } from "vscode-languageserver"
import { createStatechartServices, type Model } from "../src/index.js"

const parse = (source: string) =>
  parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(source, {
    validation: true,
  })

async function warnings(source: string) {
  const doc = await parse(source)
  const diagnostics = doc.diagnostics ?? []
  expect(diagnostics.filter((d) => d.severity === 1)).toEqual([])
  return diagnostics
    .filter((d) => d.code === "missing-event-field")
    .map((d) => ({
      severity: d.severity,
      rule: source.split("\n")[d.range.start.line]?.trim().split(" ")[1],
      path: doc.textDocument.getText(d.range),
      message: Diagnostic.getMessageString(d),
    }))
}

test("points at the required result read with a concrete event and a guard suggestion", async () => {
  const diagnostics = await warnings(`machine Probe {
    events { A(n: number, info: { inner: { size: number } }) B }
    facts { part = facts.copy.inner copy = event.info }
    ruleset raw -> number { _ => event.n }
    ruleset nested -> number { event.type == "B" => facts.part.size _ => 0 }
  }`)
  expect(diagnostics).toMatchObject([
    { severity: 2, path: "event.n", message: expect.stringMatching(/'B'.*event\.n.*event\.type/) },
    {
      severity: 2,
      path: "facts.part.size",
      message: expect.stringMatching(/'B'.*event\.info\.inner\.size.*event\.type/),
    },
  ])
})

test("checks first-hit reachability and keeps aggregate matches separate from their fallback", async () => {
  const diagnostics = await warnings(`machine Probe {
    events { A(n: number) B }
    context { enabled: boolean = false }
    facts { kind = event.type b = facts.kind == "B" large = event.n >= 10 }
    ruleset first -> number { facts.b => 1 | facts.b => event.n _ => event.n }
    ruleset guarded -> number { not facts.b => event.n _ => 0 }
    ruleset conditional -> number { facts.large => event.n _ => 0 }
    ruleset uncertain -> number { ctx.enabled => 0 _ => event.n }
    ruleset guardedMax strategy max -> number { facts.b => 0 _ => event.n }
    ruleset unknownMax strategy max -> number { ctx.enabled => 0 _ => event.n }
    ruleset total strategy sum -> number { facts.b => 1 | facts.b => event.n }
    ruleset peak strategy max -> number { facts.large => 1 _ => event.n }
    ruleset list strategy collect -> number[] { ctx.enabled => 1 | "B" == event.type => event.n }
  }`)
  expect(diagnostics.map((d) => d.rule)).toEqual(["total", "peak", "list"])
})

test("aggregate wildcards wait for all conditions, including later arms", async () => {
  const diagnostics = await warnings(`machine Probe {
    events { A(n: number) B }
    ruleset peak strategy max -> number { _ => event.n | true => 3 }
    ruleset total strategy sum -> number { _ => event.n | true => 3 }
    ruleset items strategy collect -> number[] { _ => event.n | true => 3 }
    ruleset another strategy max -> number { _ => 0 _ => event.n }
    ruleset fallback strategy max -> number { _ => event.n | false => 3 }
    ruleset direct -> number { _ => event.n | true => 3 }
  }`)
  expect(diagnostics.map((d) => d.rule)).toEqual(["fallback", "direct"])
})

test("follows known comparisons, record tests and constructor field copies", async () => {
  const diagnostics = await warnings(`newtype Count = number
    machine Probe {
      events { A(n: number) B }
      facts { tagged = event is { n } boxed = Count(event.n) copy = facts.boxed }
      ruleset size -> number { 1 > 0 => event.n _ => 0 }
      ruleset lex -> number { event.type > "A" => event.n _ => 0 }
      ruleset length -> number { event.type.length == 1 => event.n _ => 0 }
      ruleset primitive -> number { event.type is string => event.n _ => 0 }
      ruleset record -> number { facts.tagged => 1 _ => event.n }
      ruleset carried -> number { _ => facts.copy.value }
      ruleset safe -> number { event.type <= "A" => event.n _ => 0 }
    }`)
  expect(diagnostics.map((d) => d.rule)).toEqual([
    "size",
    "lex",
    "length",
    "primitive",
    "record",
    "carried",
  ])
})

test("uses independent payload contracts even inside optional results or collections", async () => {
  const diagnostics = await warnings(`
    type Maybe = number | undefined
    newtype Count = number
    data Report { Full(n: Count) Empty(n: Maybe) }
    machine Probe {
      events { A(n: number) B C }
      facts { n = event.n }
      ruleset nested -> Result<Option<number>, string> { _ => Result.Ok(Option.Some(event.n)) }
      ruleset wrapped -> Report | undefined { _ => Report.Full(Count(facts.n)) }
      ruleset loose -> Report { _ => Report.Empty(facts.n) }
      ruleset optional -> Maybe { _ => event.n }
      ruleset option -> Option<Maybe> { _ => Option.Some(facts.n) }
      ruleset list strategy collect -> Maybe[] { _ => event.n }
    }`)
  expect(diagnostics).toMatchObject([
    { rule: "nested", path: "event.n" },
    { rule: "wrapped", path: "facts.n" },
  ])
})

test("guards and bindings have their own scope, and output events are never inputs", async () => {
  const diagnostics = await warnings(`machine Probe {
    events { A(n: number) }
    internalEvents { B }
    emitted { Out }
    context { event: { n: number } }
    facts { copy = event }
    ruleset guarded -> number { event.type is "A" where true => event.n _ => 0 }
    ruleset shadow -> number { ctx is {event} where event.n > 0 => event.n _ => 0 }
    ruleset unknown -> number { ctx is {event} where event.n > 0 => 1 _ => event.n }
    ruleset filtered -> number { event.type is _ where event.type != "A" => facts.copy.n _ => 0 }
    ruleset all -> number { event.type == "A" or event.type == "B" => 0 _ => event.n }
  }`)
  expect(diagnostics).toMatchObject([
    { path: "facts.copy.n", message: expect.stringContaining("'B'") },
  ])
})

test("a shared top-level field gives no certain evidence about nested record keys", async () => {
  expect(
    await warnings(`machine Probe {
    events { A(info: { n: number }) B(info: { m: number }) }
    ruleset nested -> number { _ => event.info.n }
  }`),
  ).toEqual([])
})

test.each([
  "ruleset typo -> number { _ => event.none }",
  "facts { x = facts.y y = facts.x } ruleset cycle -> number { _ => facts.x }",
])("does not duplicate existing invalid-path diagnostics for %s", async (body) => {
  const doc = await parse(`machine Probe { events { A(n: number) B } ${body} }`)
  expect(doc.diagnostics?.some((d) => d.severity === 1)).toBe(true)
  expect(doc.diagnostics?.some((d) => d.code === "missing-event-field")).toBe(false)
})
