import { assert, expect, test } from "vite-plus/test"
import {
  analyzeStatechartGrammarCoverage,
  loadLiveRules,
  validateStatechartSource,
} from "../src/browser.js"
import { StatechartMcpServer } from "../src/mcp/server.js"
import { normalizeDiagnostics } from "../src/runtime/diagnostics.js"

test("max warns at its name independently of the sign of the candidates", async () => {
  const source = `machine Peaks {
  ruleset positive strategy max -> number { true => 2 }
  ruleset negative strategy max -> number { false => -5 }
  ruleset explicit strategy max -> number { false => -5 _ => -10 }
  ruleset total strategy sum -> number { true => 1 }
  ruleset list strategy collect -> number[] { true => 1 }
}`
  const report = await validateStatechartSource(source)
  expect(report).toMatchObject({ ok: true, warningCount: 2, errorCount: 0 })
  expect(report.diagnostics).toEqual(
    ["positive", "negative"].map((name, i) => ({
      code: "max-without-fallback",
      severity: "warning",
      message: expect.stringMatching(new RegExp(`'${name}'.*max.*'_' .*0.*match`)),
      line: i + 2,
      column: 11,
      endLine: i + 2,
      endColumn: 11 + name.length,
    })),
  )
  const live = await loadLiveRules(source)
  assert(live.ok)
  expect(live.warnings).toEqual(report.diagnostics)
})

test("unavailable bindings under negation and colliding error names still get the scope hint", async () => {
  const report = await validateStatechartSource(`error Timeout
    machine M {
      events { GO(x: Option<number>) }
      ruleset r(event: GO) -> number { not (event.x is Option.Some(n)) and n > 0 => n _ => 0 }
      ruleset s(event: GO) -> number { (event.x is Option.Some(Timeout)) and Timeout > 0 => Timeout _ => 0 }
      ruleset t(event: GO) -> number { not (event.x is Option.Some(n) and true) => n _ => 0 }
    }`)
  expect(report.diagnostics.filter((d) => d.code === "pattern-binding-out-of-scope")).toHaveLength(
    5,
  )
})

test.each(["and", "or"])("a binding cannot escape across %s", async (op) => {
  const model = (condition: string, result = "n") => `data Tone { Loud(v: number) }
machine Levels {
  events { GO(t: Tone) }
  ruleset level(event: GO) -> number { | ${condition} => ${result} | _ => 0 }
}`
  const pattern = "event.t is Tone.Loud(n)"
  const source = model(`(${pattern}) ${op} n > 1`)
  const report = await validateStatechartSource(source)
  expect(report.ok).toBe(false)
  expect(report.diagnostics).toHaveLength(2)
  for (const d of report.diagnostics) {
    expect(d).toMatchObject({
      code: "pattern-binding-out-of-scope",
      severity: "error",
      message: expect.stringMatching(/'n'.*where/),
    })
    expect(source.split("\n")[d.line - 1]!.slice(d.column - 1, d.endColumn - 1)).toBe("n")
  }
  const guarded = model(`${pattern} where n > 1 ${op} n == 0`)
  expect((await validateStatechartSource(guarded)).diagnostics).toEqual([])
  const typo = model(`${pattern} ${op} other > 1`, "1")
  expect((await validateStatechartSource(typo)).diagnostics).toMatchObject([
    { message: "Unknown or unavailable value 'other'." },
  ])
})

const valid = `type User = { name: string }
machine Dispatch {
 events { GO(user: User, amount: number) STOP(amount: number) }
 actors { fetchUser: Promise<string> }
 actions { save(x: string) }
 guards { valid(x: string) }
 facts(event: GO | STOP) { active = event.type == "GO" }
 ruleset choose(event: GO | STOP) -> number { | facts.active and event.user.name == "A" => event.amount _ => 0 }
 initial idle
 state idle {
   on GO [guard valid(event.user.name)] -> idle / save(event)
   invoke fetchUser {
     onDone -> idle / save(event.output)
     onError -> idle / save(event.error)
   }
 }
}`

test("TASK-6.1 validates only first-level event paths across declarations and invoke branches", async () => {
  const loaded = await loadLiveRules(valid)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  expect(
    loaded.bundle.evaluateRuleset("choose", {
      context: {},
      event: { type: "GO", user: { name: "A" }, amount: 7 },
    }).value,
  ).toBe(7)
  for (const [before, after] of [
    ["event.type", "event.error"],
    ["event.amount", "event.output"],
    ["valid(event.user.name)", "valid(event.missing)"],
    ["save(event)", "save(event.unknown)"],
    ["event.output", "event.error"],
    ["event.error", "event.output"],
  ] as const) {
    const report = await validateStatechartSource(valid.replace(before, after))
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "error",
        message: expect.stringContaining(after.match(/event\.\w+/)![0]),
      }),
    )
  }
})

test("path exceptions do not allow declarations named type or facts", async () => {
  expect((await validateStatechartSource("machine type {}")).ok).toBe(false)
  expect((await validateStatechartSource("data facts { Ready } machine M {}")).ok).toBe(false)
})

test("TASK-6.2 permits names shared across machines", async () => {
  const rule = "ruleset pick -> number { _ => 1 }"
  expect((await validateStatechartSource(`machine A { ${rule} } machine B { ${rule} }`)).ok).toBe(
    true,
  )
})

test.each([
  "machine M { @ }",
  "machine M { ruleset r -> number { _ => | _ => 1 } }",
  "machine M {",
])("TASK-6.5 normalizes errors across consumers for %s", async (source) => {
  const live = await loadLiveRules(source)
  assert(!live.ok)
  expect(live.errors).toHaveLength(1)
  const report = await validateStatechartSource(source)
  expect(report.diagnostics).toEqual(live.diagnostics)
  const mcp = await new StatechartMcpServer().callTool("validate_sc", { source })
  expect(JSON.parse(mcp.content[0]!.text).diagnostics).toEqual(live.diagnostics)
  const coverage = await analyzeStatechartGrammarCoverage([{ name: "bad.sc", source }])
  expect(coverage.perFile[0]?.errorCount).toBe(1)
  expect(live.errors[0]!.column).toBeGreaterThan(0)
})
test("TASK-6.5 retains distinct diagnostics at the same position", () => {
  const range = { start: { line: 0, character: 1 }, end: { line: 0, character: 2 } }
  const diagnostics = ["one", "two"].map((message) => ({ severity: 1 as const, range, message }))
  expect(normalizeDiagnostics({ diagnostics }).map((d) => d.message)).toEqual(["one", "two"])
})

test("points at the unknown name inside a nested type and suggests a correction", async () => {
  const source = "machine M { context { x: Record<string, (string2 | null)[]> } }"
  const column = source.indexOf("string2") + 1
  const report = await validateStatechartSource(source)
  expect(report.ok).toBe(false)
  expect(report.diagnostics).toEqual([
    {
      severity: "error",
      code: "unknown-type",
      message: "Unknown type 'string2'. Did you mean 'string'?",
      line: 1,
      column,
      endLine: 1,
      endColumn: column + "string2".length,
    },
  ])
})

test("resolves forward references and nested built-ins in file and machine declarations", async () => {
  const report = await validateStatechartSource(`
    type Batch = ReadonlyArray<Partial<Item>>
    data LookupResult { Found(id: Id) }
    newtype Id = string
    type Item = { id: Id, result: LookupResult, time?: Date }
    machine A {
      events { GO(ids: Array<LocalId>, items: Batch) }
      actors { fetch: Promise<Record<string, Local>> }
      type Local = Pick<Item, "id"> | Omit<Item, "time"> | LocalResult
      data LocalResult { Saved(id: LocalId) }
      newtype LocalId = number
    }
    machine B { type Local = boolean | undefined | void | unknown | never | null }
  `)
  expect(report.diagnostics).toEqual([])
})

test("isolates machine types from file declarations, sibling machines and other documents", async () => {
  const report = await validateStatechartSource(`
    type Bad = Local
    machine A { type Local = string }
    machine B { events { GO(x: Local, y: A.Local) } }
  `)
  expect(report.diagnostics.map((d) => d.message)).toEqual([
    "Unknown type 'Local'.",
    "Unknown type 'Local'.",
    "Unknown type 'A.Local'.",
  ])
  expect((await validateStatechartSource("type Copy = Bad machine C {}")).ok).toBe(false)
})

test.each([
  ["Promise", "Promise", 1, 0],
  ["Array<Record<string>>", "Record", 2, 1],
  ["Array<string, number>", "Array", 1, 2],
  ["boolean<number>", "boolean", 0, 1],
  ["User<string>", "User", 0, 1],
] as const)("checks type argument count for %s", async (type, name, expected, actual) => {
  const report = await validateStatechartSource(
    `type User = string machine M { actions { save(x: ${type}) } }`,
  )
  expect(report.diagnostics).toMatchObject([
    {
      severity: "error",
      message: `Type '${name}' expects ${expected} type argument${expected === 1 ? "" : "s"}, got ${actual}.`,
    },
  ])
})

test.each([
  ["Accepted(0)", "Accepted(battery: number)", "Final states cannot take parameters."],
  ["Accepted", "Accepted", "Consider marking it as 'final Accepted'"],
])("dead-end advice respects the input contract of %s", async (target, declaration, advice) => {
  const source = `machine Cabinet { initial ${target} state ${declaration} {} }`
  const report = await validateStatechartSource(source)
  const column = source.lastIndexOf("Accepted") + 1
  expect(report).toMatchObject({
    ok: true,
    diagnostics: [
      {
        code: "dead-end-state",
        severity: "warning",
        message: expect.stringContaining(advice),
        line: 1,
        column,
        endLine: 1,
        endColumn: column + "Accepted".length,
      },
    ],
  })
})

test.each([
  ["machine Bad { final A }", "missing-initial-state", "Bad", "error"],
  ["machine M { initial A state A { final B final C } }", "missing-initial-state", "A", "error"],
  [
    "machine M { initial P parallel P { region R { final A } } }",
    "missing-initial-state",
    "R",
    "error",
  ],
  ["machine M { initial A final A final A }", "duplicate-state", "A", "error"],
  ["machine M { initial A final A final B }", "unreachable-state", "B", "warning"],
  [
    "machine M { ruleset route -> number { true => 1 } }",
    "first-without-fallback",
    "route",
    "warning",
  ],
  [
    "machine M { ruleset r -> number { _ => 1 | true => 2 } }",
    "unreachable-rule-arm",
    "| true => 2",
    "warning",
  ],
] as const)("keeps a stable code and range in %s", async (source, code, span, severity) => {
  const report = await validateStatechartSource(source)
  const column = source.lastIndexOf(span) + 1
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({
      code,
      severity,
      line: 1,
      column,
      endLine: 1,
      endColumn: column + span.length,
    }),
  )
})
