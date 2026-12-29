import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { createRequire } from "node:module"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { loadLiveRules, validateStatechartSource } from "../src/browser.js"
import { createStatechartServices, type Model } from "../src/index.js"
import { compileDualFixture } from "./dual-fixture.js"

const row = `type Row = { memo?: string, other: Option<string> }
newtype Label = string`

function model(where: string, target = "memo", extra = "") {
  return `${row}
machine View {
  events { READ(row: Row) }
  actions { show(text: string) }
  ruleset incoming(event: READ) -> Row { _ => event.row }
  initial Start
  state Start {
    on READ -> match incoming(event) {
      { memo, other } where ${where} => End / show(${target})
      ${extra}
      _ => End
    }
  }
  final End
}`
}

const diagnostics = async (source: string) => (await validateStatechartSource(source)).diagnostics

test.each([
  "memo is string",
  "true and (memo is string and Label(memo) is Label(_))",
  '(memo is "") and true',
  "(memo is string and true) and (false or Label(memo) is Label(_))",
  "memo is string and (other is Option.Some(memo) where memo is string)",
])("a positive proof protects the same captured binding in %s", async (expr) => {
  expect(await diagnostics(model(expr))).toEqual([])
})

test.each([
  "true",
  "memo",
  "memo is _",
  'memo != ""',
  "memo is string or true",
  "(memo is string or false) and true",
  "not (memo is string)",
  "not not (memo is string)",
  "!(memo is string)",
  "other is Option.Some(memo) where memo is string",
  "event.row.memo is string",
])("no positive proof escapes %s", async (expr) => {
  expect(await diagnostics(model(expr))).toMatchObject([
    { severity: "error", message: expect.stringMatching(/'memo'.*undefined/) },
  ])
})

test("proofs cannot travel backwards, between arms, to a fresh read or from a nested binding", async () => {
  for (const source of [
    model("Label(memo) is Label(_) and memo is string", '"ok"'),
    model("memo is string", "memo", "{ memo } => End / show(memo)"),
    model("memo is string", "event.row.memo"),
    model("(other is Option.Some(memo) where memo is string) and Label(memo) is Label(_)", '"ok"'),
  ]) {
    expect(await diagnostics(source)).toMatchObject([
      { severity: "error", message: expect.stringContaining("undefined") },
    ])
  }
  expect(await diagnostics(model("other is Option.Some(inner)", "inner"))).toContainEqual(
    expect.objectContaining({
      severity: "error",
      message: expect.stringMatching(/unavailable.*inner/),
    }),
  )
})

test("a present optional key still needs a value proof on every route and in rules", async () => {
  const source = `${row}
  machine Probe {
    events { READ(row: Row) }
    actors { load: Row }
    context { current: Row | undefined }
    ruleset text(event: READ) -> string { event.row is { memo } where memo is string => memo _ => "-" }
    initial Start
    state Start {
      on READ -> Route
      invoke load { onDone -> match event.output {
        { memo } where memo is string => Show(memo)
        _ => Start
      } }
    }
    choice Route { match ctx.current {
      { memo } where memo is string => Show(memo)
      _ => Start
    } }
    state Show(text: string) { on READ -> Start }
  }`
  expect(await diagnostics(source)).toEqual([])
  for (const expr of ["", " where memo is string or true", " where not (memo is string)"]) {
    const bad = await diagnostics(source.replaceAll(" where memo is string", expr))
    expect(bad.map((d) => d.message)).toEqual(
      Array(3).fill(expect.stringMatching(/'memo'.*not assignable/)),
    )
  }
})

test("a record check narrows the captured record only, without proving optional children", async () => {
  const source = `type Message = { detail?: { memo?: string } }
  machine M {
    events { GO(message: Message) }
    ruleset selected(event: GO) -> string {
      event.message is { detail } where detail is { memo } => detail.memo
      _ => ""
    }
  }`
  expect(await diagnostics(source)).toMatchObject([
    { message: expect.stringMatching(/detail\.memo.*not assignable/) },
  ])
  expect(await diagnostics(source.replace("memo?:", "memo:"))).toEqual([])
})

const proofs = `data Decision { Accept(title: string) Skip }
newtype Title = string
error Refused(reason: string)
type InputRow = {
  memo?: string | number, alt?: Option<string>, chosen?: Decision,
  detail?: { note: string }, failure?: Refused, active?: boolean
}
machine Proof {
  events { READ(row: InputRow) }
  ruleset selected(event: READ) -> string {
    event.row is { chosen } where chosen is Decision.Accept(_) => chosen.title
    | event.row is { detail } where detail is { note } => detail.note
    | event.row is { failure } where failure is Refused(_) => failure.reason
    | event.row is { memo } where memo is "" => memo
    | event.row is { memo, alt } where
        (alt is Option.Some(memo) where memo is string) and memo is string => memo
    _ => "-"
  }
  ruleset safe(event: READ) -> boolean {
    event.row is { memo, alt } where
      (alt is Option.Some(other) where memo is string and Title(memo) is Title(_)) => true
    _ => false
  }
  ruleset amount(event: READ) -> number {
    event.row is { memo } where memo is number and memo + 1 > 0 => memo + 1
    _ => 0
  }
  ruleset flag(event: READ) -> boolean { event.row is { active } where active is boolean => active _ => false }
  ruleset keep(event: READ) -> Decision {
    event.row is { chosen } where chosen is Decision.Accept(_) => chosen
    _ => Decision.Skip
  }
}`

test("positive type and variant proofs have the same meaning in live rules and strict TS", async ({
  onTestFinished,
}) => {
  const live = await loadLiveRules(proofs)
  expect(live.diagnostics).toEqual([])
  if (!live.ok) throw new Error(JSON.stringify(live.errors))
  const chosen = { _adt: "Decision", _tag: "Accept", title: "received" }
  const alt = { _adt: "Option", _tag: "Some", value: "inner" }
  const dest = await compileDualFixture(proofs, onTestFinished)
  const generated = createRequire(import.meta.url)(join(dest, "src", "rules.js")).rulesProof
  for (const [rule, row, value] of [
    ["selected", { chosen }, "received"],
    ["selected", { detail: { note: "ok" } }, "ok"],
    ["selected", { failure: { _tag: "Refused", reason: "no" } }, "no"],
    ["selected", { memo: "" }, ""],
    ["selected", { memo: "outer", alt }, "outer"],
    ["safe", { memo: 3, alt }, false],
    ["safe", { memo: "yes", alt }, true],
    ["amount", { memo: 4 }, 5],
    ["flag", { active: true }, true],
    ["keep", { chosen }, chosen],
  ] as const) {
    const input = { context: {}, event: { type: "READ", row } }
    expect(live.bundle.evaluateRuleset(rule, input).value).toEqual(value)
    expect(generated[`evalRule_${rule}`](input)).toEqual(value)
  }
}, 40000)

test("the selected data variant does not grant access to another case's fields", async () => {
  for (const proof of ["chosen is Decision.Skip", "chosen is Decision.Accept(_) or true"]) {
    const source = proofs.replace("chosen is Decision.Accept(_)", proof)
    expect(await diagnostics(source)).toMatchObject([
      { message: expect.stringContaining("chosen.title") },
    ])
  }
})

test.each([
  ["{ memo: string } | { process: number }", "{ memo }", "{ memo }", "item.memo"],
  ["unknown", "Decision.Accept(_)", "Decision.Accept(memo)", "item.title"],
  ["object", "Label(_)", "Label(memo)", "item.value"],
  ["unknown | Option<string>", "Option.Some(_)", "Option.Some(memo)", "item.value"],
])(
  "an open or untyped %s cannot prove a later payload read solely by matching %s",
  async (type, test, capture, path) => {
    const source = `data Decision { Accept(title: string) Skip }
  newtype Label = string
  type Wrapper = { item: ${type} }
  machine M {
    events { GO(row: Wrapper) }
    actions { show(value: string) }
    ruleset select(event: GO) -> Wrapper { _ => event.row }
    initial Start
    state Start {
      on GO -> match select(event) {
        { item } where item is ${test} => End / show(${path})
        _ => Skip
      }
    }
    final End final Skip
  }`
    expect(await diagnostics(source)).toMatchObject([
      { severity: "error", message: expect.stringContaining(path) },
    ])
    const safe = source
      .replace(`{ item } where item is ${test}`, `{ item: ${capture} } where memo is string`)
      .replace(`show(${path})`, "show(memo)")
    expect(await diagnostics(safe)).toEqual([])
    expect(await diagnostics(safe.replace(" where memo is string", ""))).toMatchObject([
      { severity: "error", message: expect.stringMatching(/'memo'.*not assignable/) },
    ])
  },
)

test("CLI and LSP agree on the guarded binding and the unguarded use site", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "stateclause-where-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, "view.sc")
  const source = model("memo is string")
  writeFileSync(path, source)
  const cli = join(import.meta.dirname, "../dist/cli/main.mjs")
  const run = (...args: string[]) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ["--disallow-code-generation-from-strings", cli, ...args, "--json"],
        { encoding: "utf8", timeout: 15000 },
      ),
    )
  expect(run("validate", path)).toMatchObject({ ok: true, files: [{ diagnostics: [] }] })
  writeFileSync(path, proofs)
  for (const [row, value, ruleId] of [
    [{}, "-", "selected#5"],
    [{ memo: "" }, "", "selected#3"],
  ] as const) {
    const input = JSON.stringify({ context: {}, event: { type: "READ", row } })
    expect(run("eval", path, "--ruleset", "selected", "-i", input)).toMatchObject({
      ok: true,
      results: { selected: { value, matchedArms: [{ ruleId }] } },
    })
  }
  const parse = (source: string) =>
    parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(source, {
      validation: true,
    })
  expect((await parse(source)).diagnostics).toEqual([])
  const doc = await parse(model("memo is string or true"))
  expect(doc.diagnostics).toMatchObject([{ severity: 1, code: "possibly-undefined" }])
  expect(doc.textDocument.getText(doc.diagnostics![0]!.range)).toBe("memo")
}, 30000)
