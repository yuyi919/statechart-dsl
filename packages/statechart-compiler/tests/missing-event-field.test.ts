import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { Diagnostic } from "vscode-languageserver"
import { loadLiveRules } from "../src/browser.js"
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
      rule: source.split("\n")[d.range.start.line]?.trim().split(/[ (]/)[1],
      path: doc.textDocument.getText(d.range),
      message: Diagnostic.getMessageString(d),
    }))
}

async function errors(source: string) {
  const doc = await parse(source)
  return (doc.diagnostics ?? [])
    .filter((d) => d.severity === 1)
    .sort((a, b) => a.range.start.line - b.range.start.line)
    .map((d) => ({
      code: d.code,
      path: doc.textDocument.getText(d.range),
      message: Diagnostic.getMessageString(d),
    }))
}

test("an eager constructor cannot rely on a guard around the eventual result", async () => {
  const source = `newtype Count = number
    machine Probe {
      events { A(n: number) B C }
      facts(event: A | B | C) { boxed = Count(event.n) }
      ruleset read(event: A | B | C) -> number { event.type == "A" => facts.boxed.value _ => 0 }
    }`
  expect(await errors(source)).toEqual([
    {
      code: "missing-fact-event-field",
      path: "event.n",
      message: expect.stringMatching(/'B'.*event\.n.*boxed/),
    },
  ])
  expect(await warnings(source.replace("Count = number", "Count = number | undefined"))).toEqual([])
})

test("even a facts-only machine checks nested payloads and aliases against internal events", async () => {
  const source = `type Row = { stats: { n: number } }
    type Maybe = number | undefined
    data Box { Full(n: Option<number>) Loose(n: Option<Maybe>) }
    error Missing(n: number)
    machine Probe {
      events { A(row: Row) }
      internalEvents { TICK }
      facts(event: A | TICK) {
        boxed = Box.Full(Option.Some(facts.sample.n))
        loose = Box.Loose(Option.Some(facts.sample.n))
        err = Missing(facts.copy.row.stats.n)
        sample = facts.copy.row.stats
        copy = event
      }
    }`
  expect(await errors(source)).toMatchObject([
    {
      code: "missing-fact-event-field",
      path: "facts.sample.n",
      message: expect.stringMatching(/'TICK'.*event\.row\.stats\.n/),
    },
    { code: "missing-fact-event-field", path: "facts.copy.row.stats.n" },
  ])
})

test("a shared parameter name does not make nested paths common to every event", async () => {
  const source = `type Row = { stats: { n: number } }
    type Empty = { stats: { m: number } }
    newtype Count = number
    machine Probe {
      events { A(row: Row) B(row: Empty) }
      facts(event: A | B) {
        copy = event.row
        stats = facts.copy.stats
        guarded = facts.stats.n is number and Count(facts.stats.n) is Count(_)
        direct = Count(facts.stats.n)
      }
    }`
  expect(await errors(source)).toMatchObject([
    {
      code: "missing-fact-event-field",
      path: "facts.stats.n",
      message: expect.stringMatching(/'B'.*event\.row\.stats\.n.*direct/),
    },
  ])
  // One event's own union or optional property is checked by machine-values,
  // not a second time as an event that never declares this field.
  for (const other of ["Row | Empty", "{ stats: { n?: number } }"]) {
    const diagnostics = await errors(source.replace("B(row: Empty)", `B(row: ${other})`))
    expect(diagnostics).toMatchObject([{ code: "possibly-undefined", path: "facts.stats.n" }])
  }
})

test("a declared constructor field has its own contract, independent of its original event", async () => {
  const source = `newtype Raw = number | undefined
    newtype Count = number
    machine Probe {
      events { A(n: number) B }
      facts(event: A | B) { wrapped = Raw(event.n) copy = facts.wrapped.value boxed = Count(facts.copy) }
    }`
  expect(await errors(source)).toMatchObject([{ code: "possibly-undefined", path: "facts.copy" }])
})

test("a possible eager read is unsafe, but short-circuited calls are never evaluated", async () => {
  const source = `newtype Count = number
    machine Probe {
      events { A(n: number) B }
      context { enabled: boolean }
      facts(event: A | B) {
        hasPayload = event.type == "A"
        guarded = facts.hasPayload and Count(event.n) is Count(_)
        record = event is { n } and Count(event.n) is Count(_)
        guardedWhere = event.type is "A" where Count(event.n) is Count(_)
        skipped = event.type == "B" or Count(event.n) is Count(_)
        never = false and Count(event.n) is Count(_)
        possible = ctx.enabled and Count(event.n) is Count(_)
      }
    }`
  expect(await errors(source)).toMatchObject([
    {
      code: "missing-fact-event-field",
      path: "event.n",
      message: expect.stringContaining("possible"),
    },
  ])
})

test("a rule condition may evaluate after an uncertain first arm, unlike a guarded or unreachable call", async () => {
  const source = `newtype Count = number
    machine Probe {
      events { A(n: number) B }
      context { enabled: boolean }
      ruleset test(event: A | B) -> boolean {
        ctx.enabled => false
        | Count(event.n) is Count(_) => true
        _ => false
      }
    }`
  expect(await errors(source)).toMatchObject([
    {
      code: "missing-condition-event-field",
      path: "event.n",
      message: expect.stringContaining("test"),
    },
  ])
  expect(await errors(source.replace("ctx.enabled", 'event.type == "B"'))).toEqual([])
  expect(
    await errors(source.replace("Count(event.n)", 'event.type == "A" and Count(event.n)')),
  ).toEqual([])
})

test("invalid declared payloads fail before any constructor or untyped container is evaluated", async () => {
  const source = `newtype Count = number newtype Wrap = unknown machine Probe {
    events { A(n: number) }
    facts(event: A) { wrapped = Option.Some(event.n) loose = Wrap(Option.Some(event.n)) }
    ruleset test(event: A) -> boolean { Count(event.n) is Count(_) => true _ => false }
  }`
  const input = { context: {}, event: { type: "A" } }
  for (const text of [
    source,
    source.replace("Wrap = unknown", "Wrap = Option<number> | object"),
    source.replace("Option.Some(event.n)", "Option.Some(Count(event.n))"),
  ] as const) {
    const live = await loadLiveRules(text)
    if (!live.ok) throw new Error(JSON.stringify(live.errors))
    expect(() => live.bundle.evaluateRuleset("test", input)).toThrow(
      expect.objectContaining({ name: "RuleInputError", rule: "test", path: "event.n" }),
    )
  }
})

function lifecycle(states: string, facts = "copied = event.ok boxed = Flag(facts.copied)") {
  return `newtype Flag = boolean
    machine Probe {
      events { GO(ok: boolean) }
      facts(event: GO) { ${facts} }
      ruleset later(event: GO) -> boolean { _ => true }
      ${states}
      final End
    }`
}

test.each([
  ["{ ok: boolean }", "boxed = Flag(event)"],
  ["{ ok: boolean }", "copy = event boxed = Flag(facts.copy)"],
  ["Option<boolean>", "raw = Option.Some(event.ok) boxed = Flag(facts.raw)"],
  ["Result<boolean, string>", "raw = Result.Ok(event.ok) boxed = Flag(facts.raw)"],
  ["Option<boolean> | undefined", "raw = Option.Some(event.ok) boxed = Flag(facts.raw)"],
])("a lifecycle event cannot supply %s through %s", async (type, facts) => {
  const source = lifecycle(
    "initial Start state Start { after 1ms [ruleset later(event)] -> End }",
    facts,
  ).replace("Flag = boolean", "Flag = " + type)
  expect(await errors(source)).toMatchObject([{ code: "rule-event-domain", path: "later" }])
  expect(await errors(source.replace("after 1ms", "on GO"))).toEqual([])
  expect(await errors(source.replace("Flag = " + type, "Flag = unknown"))).toMatchObject([
    { code: "rule-event-domain", path: "later" },
  ])
})

test("a whole facts record can be consumed after construction, but not recursively", async () => {
  const source = lifecycle(
    "initial Route choice Route { match later(event) { _ => End } }",
    "ok = event.ok",
  )
    .replace("Flag = boolean", "Flag = { ok: boolean }")
    .replace("_ => true", "Flag(facts) is Flag(_) => true _ => false")
  expect(await errors(source)).toMatchObject([{ code: "rule-event-domain", path: "later" }])
  expect(
    await errors(source.replace("initial Route", "initial A state A { on GO -> Route }")),
  ).toEqual([])
  const recursive = `machine Cycle { facts { self = Option.Some(facts) } }`
  expect(await errors(recursive)).toMatchObject([
    { path: "facts", message: expect.stringMatching(/cycl/i) },
  ])
})

test("a timer selects only the shared facts, even beside eager event-only constructors", async () => {
  const states =
    "initial Start state Start { on GO [ruleset later(event)] -> End after 50ms [ruleset later(event)] -> End }"
  const bad = lifecycle(states)
  expect(await errors(bad)).toMatchObject([{ code: "rule-event-domain", path: "later" }])
  const split = bad
    .replace("initial Start", "ruleset timer -> boolean { _ => true } initial Start")
    .replace("50ms [ruleset later(event)]", "50ms [ruleset timer]")
  expect(await errors(split)).toEqual([])
  const live = await loadLiveRules(split)
  if (!live.ok) throw new Error(JSON.stringify(live.errors))
  expect(live.bundle.evaluateRuleset("timer", { context: {} }).facts).toEqual({})
  expect(
    live.bundle.evaluateRuleset("later", { context: {}, event: { type: "GO", ok: true } }).facts,
  ).toHaveProperty("boxed")
})

test("only a business rule can evaluate a condition using an event-dependent fact", async () => {
  const source = lifecycle(
    `ruleset now -> boolean { Flag(facts.copied) is Flag(_) => true _ => false }
    initial Start state Start { on GO [ruleset later(event)] -> End after 50ms [ruleset now] -> End }`,
    "copied = event.ok",
  )
  expect(await errors(source)).toMatchObject([{ code: "fact-event-domain", path: "facts.copied" }])
  expect(await errors(source.replace("Flag(facts.copied)", "Flag(true)"))).toEqual([])
})

test("only choices entered with a lifecycle event lack a required business payload", async () => {
  const route = (entry: string) =>
    lifecycle(`${entry} choice Route { match later(event) { _ => End } }`)
  expect(await errors(route("initial Start state Start { on GO -> Route }"))).toEqual([])
  for (const entry of [
    "initial Start state Start { timeout 1ms -> Route }",
    "initial Route",
    "context { flag: boolean } initial Start state Start { after 1s -> First } choice First { match ctx.flag { _ => Route } }",
    "initial Start state Start { initial Finished final Finished onDone -> Route }",
    "actors { load: boolean } initial Start state Start { invoke load { onDone -> match event.output { _ => Route } } }",
  ]) {
    expect(await errors(route(entry))).toMatchObject([
      {
        code: "rule-event-domain",
        path: "later",
        message: expect.stringMatching(/lifecycle or initial/),
      },
    ])
  }
})

test("points at the required result read with a concrete event and a guard suggestion", async () => {
  const diagnostics = await warnings(`machine Probe {
    events { A(n: number, info: { inner: { size: number } }) B }
    facts(event: A | B) { part = facts.copy.inner copy = event.info }
    ruleset raw(event: A | B) -> number { _ => event.n }
    ruleset nested(event: A | B) -> number { event.type == "B" => facts.part.size _ => 0 }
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
    facts(event: A | B) { kind = event.type b = facts.kind == "B" large = event.n >= 10 }
    ruleset first(event: A | B) -> number { facts.b => 1 | facts.b => event.n _ => event.n }
    ruleset guarded(event: A | B) -> number { not facts.b => event.n _ => 0 }
    ruleset conditional(event: A | B) -> number { facts.large => event.n _ => 0 }
    ruleset uncertain(event: A | B) -> number { ctx.enabled => 0 _ => event.n }
    ruleset guardedMax(event: A | B) strategy max -> number { facts.b => 0 _ => event.n }
    ruleset unknownMax(event: A | B) strategy max -> number { ctx.enabled => 0 _ => event.n }
    ruleset total(event: A | B) strategy sum -> number { facts.b => 1 | facts.b => event.n }
    ruleset peak(event: A | B) strategy max -> number { facts.large => 1 _ => event.n }
    ruleset list(event: A | B) strategy collect -> number[] { ctx.enabled => 1 | "B" == event.type => event.n }
  }`)
  expect(diagnostics.map((d) => d.rule)).toEqual(["total", "peak", "list"])
})

test("aggregate wildcards wait for all conditions, including later arms", async () => {
  const diagnostics = await warnings(`machine Probe {
    events { A(n: number) B }
    ruleset peak(event: A | B) strategy max -> number { _ => event.n | true => 3 }
    ruleset total(event: A | B) strategy sum -> number { _ => event.n | true => 3 }
    ruleset items(event: A | B) strategy collect -> number[] { _ => event.n | true => 3 }
    ruleset another(event: A | B) strategy max -> number { _ => 0 _ => event.n }
    ruleset fallback(event: A | B) strategy max -> number { _ => event.n | false => 3 }
    ruleset direct(event: A | B) -> number { _ => event.n | true => 3 }
  }`)
  expect(diagnostics.map((d) => d.rule)).toEqual(["fallback", "direct"])
})

test("follows known comparisons, record tests and constructor field copies", async () => {
  const diagnostics = await warnings(`newtype Count = number | undefined
    machine Probe {
      events { A(n: number) B }
      facts(event: A | B) { tagged = event is { n } boxed = Count(event.n) copy = facts.boxed }
      ruleset size(event: A | B) -> number { 1 > 0 => event.n _ => 0 }
      ruleset lex(event: A | B) -> number { event.type > "A" => event.n _ => 0 }
      ruleset length(event: A | B) -> number { event.type.length == 1 => event.n _ => 0 }
      ruleset primitive(event: A | B) -> number { event.type is string => event.n _ => 0 }
      ruleset record(event: A | B) -> number { facts.tagged => 1 _ => event.n }
      ruleset carried(event: A | B) -> number { _ => facts.copy.value }
      ruleset safe(event: A | B) -> number { event.type <= "A" => event.n _ => 0 }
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
      facts(event: A | B | C) { n = event.n }
      ruleset nested(event: A | B | C) -> Result<Option<number>, string> { _ => Result.Ok(Option.Some(event.n)) }
      ruleset wrapped(event: A | B | C) -> Report | undefined { _ => Report.Full(Count(facts.n)) }
      ruleset loose(event: A | B | C) -> Report { _ => Report.Empty(facts.n) }
      ruleset optional(event: A | B | C) -> Maybe { _ => event.n }
      ruleset option(event: A | B | C) -> Option<Maybe> { _ => Option.Some(facts.n) }
      ruleset list(event: A | B | C) strategy collect -> Maybe[] { _ => event.n }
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
    facts(event: A | B) { copy = event }
    ruleset guarded(event: A | B) -> number { event.type is "A" where true => event.n _ => 0 }
    ruleset shadow(event: A | B) -> number { ctx is {event} where event.n > 0 => event.n _ => 0 }
    ruleset unknown(event: A | B) -> number { ctx is {event} where event.n > 0 => 1 _ => event.n }
    ruleset filtered(event: A | B) -> number { event.type is _ where event.type != "A" => facts.copy.n _ => 0 }
    ruleset all(event: A | B) -> number { event.type == "A" or event.type == "B" => 0 _ => event.n }
  }`)
  expect(diagnostics).toMatchObject([
    { path: "facts.copy.n", message: expect.stringContaining("'B'") },
  ])
})

test("a shared top-level field gives no certain evidence about nested record keys", async () => {
  expect(
    await warnings(`machine Probe {
    events { A(info: { n: number }) B(info: { m: number }) }
    ruleset nested(event: A | B) -> number { _ => event.info.n }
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
