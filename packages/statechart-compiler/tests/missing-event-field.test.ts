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
      rule: source.split("\n")[d.range.start.line]?.trim().split(" ")[1],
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
      facts { boxed = Count(event.n) }
      ruleset read -> number { event.type == "A" => facts.boxed.value _ => 0 }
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
      facts {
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
      facts {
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
      facts { wrapped = Raw(event.n) copy = facts.wrapped.value boxed = Count(facts.copy) }
    }`
  expect(await errors(source)).toMatchObject([{ code: "possibly-undefined", path: "facts.copy" }])
})

test("a possible eager read is unsafe, but short-circuited calls are never evaluated", async () => {
  const source = `newtype Count = number
    machine Probe {
      events { A(n: number) B }
      context { enabled: boolean }
      facts {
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
      ruleset test -> boolean {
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

test("live checks the reached constructor argument, including calls inside untyped containers", async () => {
  const source = `newtype Count = number newtype Wrap = unknown machine Probe {
    events { A(n: number) }
    facts { wrapped = Option.Some(event.n) loose = Wrap(Option.Some(event.n)) }
    ruleset test -> boolean { Count(event.n) is Count(_) => true _ => false }
  }`
  const input = { context: {}, event: { type: "A" } }
  for (const [text, label] of [
    [source, "test#0"],
    [source.replace("Wrap = unknown", "Wrap = Option<number> | object"), "test#0"],
    [source.replace("Option.Some(event.n)", "Option.Some(Count(event.n))"), "Probe"],
  ] as const) {
    const live = await loadLiveRules(text)
    if (!live.ok) throw new Error(JSON.stringify(live.errors))
    expect(() => live.bundle.evaluateRuleset("test", input)).toThrow(
      new TypeError("Missing required value: " + label + " event.n"),
    )
  }
})

function lifecycle(states: string, facts = "copied = event.ok boxed = Flag(facts.copied)") {
  return `newtype Flag = boolean
    machine Probe {
      events { GO(ok: boolean) }
      facts { ${facts} }
      ruleset later -> boolean { _ => true }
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
    "initial Start state Start { after 1ms [ruleset later] -> End }",
    facts,
  ).replace("Flag = boolean", "Flag = " + type)
  expect(await errors(source)).toMatchObject([{ code: "missing-guard-event-field", path: "later" }])
  expect(await errors(source.replace("after 1ms", "on GO"))).toEqual([])
  expect(await errors(source.replace("Flag = " + type, "Flag = unknown"))).toEqual([])
})

test("a whole facts record can be consumed after construction, but not recursively", async () => {
  const source = lifecycle(
    "initial Route choice Route { match later { _ => End } }",
    "ok = event.ok",
  )
    .replace("Flag = boolean", "Flag = { ok: boolean }")
    .replace("_ => true", "Flag(facts) is Flag(_) => true _ => false")
  expect(await errors(source)).toMatchObject([
    { code: "missing-choice-event-field", path: "later" },
  ])
  expect(await errors(source.replace("Flag(facts)", 'event.type == "GO" and Flag(facts)'))).toEqual(
    [],
  )
  const recursive = `machine Cycle { facts { self = Option.Some(facts) } }`
  expect(await errors(recursive)).toMatchObject([
    { path: "facts", message: expect.stringMatching(/cycl/i) },
  ])
})

test("a lifecycle guard evaluates facts even if its rule never reads them", async () => {
  const states =
    "initial Start state Start { on GO [ruleset later] -> End after 50ms [ruleset later] -> End }"
  expect(await errors(lifecycle(states))).toEqual([
    {
      code: "missing-guard-event-field",
      path: "later",
      message: expect.stringMatching(/later.*boxed.*event\.ok/),
    },
  ])
  expect(
    await errors(
      lifecycle(states, 'copied = event.type == "GO" and event.ok boxed = Flag(facts.copied)'),
    ),
  ).toEqual([])
})

test("lifecycle guards only evaluate their own rule conditions", async () => {
  const source = lifecycle(
    `ruleset now -> boolean { Flag(facts.copied) is Flag(_) => true _ => false }
    initial Start state Start { on GO [ruleset now] -> End after 50ms [ruleset later] -> End }`,
    "copied = event.ok",
  )
  expect(await errors(source)).toEqual([])
  expect(
    await errors(source.replace("after 50ms [ruleset later]", "after 50ms [ruleset now]")),
  ).toMatchObject([
    {
      code: "missing-guard-event-field",
      path: "now",
      message: expect.stringContaining("event.ok"),
    },
  ])
})

test("only choices entered with a lifecycle event lack a required business payload", async () => {
  const route = (entry: string) => lifecycle(`${entry} choice Route { match later { _ => End } }`)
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
        code: "missing-choice-event-field",
        path: "later",
        message: expect.stringMatching(/later.*boxed.*event\.ok/),
      },
    ])
  }
})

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
  const diagnostics = await warnings(`newtype Count = number | undefined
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
