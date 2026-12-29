import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, validateStatechartSource } from "../src/browser.js"
import { createStatechartServices, type Model } from "../src/index.js"
import { compileDualFixture } from "./dual-fixture.js"

const forward = `type Row = { memo?: string }
machine Forward {
  events { GO(row: Row) }
  actions { show(text: string) }
  facts(event: GO) { label = event.row.memo }
  ruleset take -> boolean { _ => true }
  initial Start
  state Start { on GO -> match take { _ => Done / show(facts.label) } }
  final Done
}`

function atPath(source: string, path: string) {
  expect(source).toContain(path)
  const lines = source.slice(0, source.lastIndexOf(path)).split("\n")
  const column = lines.at(-1)!.length + 1
  return {
    severity: "error",
    line: lines.length,
    column,
    endLine: lines.length,
    endColumn: column + path.length,
    message: expect.stringContaining(path),
  }
}

test("the CLI, live interpreter and language service reject the same optional argument", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "optional-values-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "forward.sc")
  writeFileSync(file, forward)
  const cli = join(import.meta.dirname, "../dist/cli/main.mjs")
  const args = ["--disallow-code-generation-from-strings", cli, "validate", file, "--json"]
  const result = spawnSync(process.execPath, args, {
    encoding: "utf8",
    timeout: 10000,
  })
  expect(result.status, result.stderr || result.stdout).toBe(1)
  const issue = atPath(forward, "facts.label")
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: false,
    files: [{ errorCount: 1, diagnostics: [issue] }],
  })
  expect(await loadLiveRules(forward)).toMatchObject({ ok: false, diagnostics: [issue] })
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(forward, { validation: true })
  expect(doc.diagnostics).toMatchObject([
    {
      severity: 1,
      range: {
        start: { line: issue.line - 1, character: issue.column - 1 },
        end: { line: issue.endLine - 1, character: issue.endColumn - 1 },
      },
    },
  ])
})

const types = `type Maybe = string | undefined
type Info = { text: string }
type Row = { memo?: string, alternative: Maybe, info?: Info, extra: Info | undefined }
type Payload = Row`

// Ordinary host calls must be checked even without ADTs, compound guards or match bindings.
test.each([
  ['-> Review("ok") / show(event.row.memo)', "event.row.memo"],
  ['[guard accepts(event.row.alternative)] -> Review("ok")', "event.row.alternative"],
  ['-> match take { _ => Review("ok") / show(facts.copy) }', "facts.copy"],
  ["-> match take { _ => Review(facts.row.alternative) }", "facts.row.alternative"],
  ["-> match take { _ => Review(facts.info.text) }", "facts.info.text"],
  ['-> match take { _ => Review("ok") / show(facts.extra) }', "facts.extra"],
])("checks the parameter type at %s", async (edge, path) => {
  const source = `${types}
  type Slot = string
  machine Check {
    events { GO(row: Payload) }
    actions { show(value: Slot) }
    guards { accepts(value: Slot) }
    facts(event: GO) {
      row = event.row
      copy = facts.label
      label = facts.row.memo
      info = facts.row.info
      extra = facts.row.extra.text
    }
    ruleset take -> boolean { _ => true }
    initial Start
    state Start { on GO ${edge} }
    state Review(text: Slot) { on GO -> Start }
  }`
  const optional = source.replace("type Slot = string", "type Slot = Maybe")
  expect((await validateStatechartSource(optional)).diagnostics).toEqual([])
  expect((await validateStatechartSource(source)).diagnostics).toMatchObject([atPath(source, path)])
})

test.each([
  ["facts(event: GO) { boxed = Message.Send(Label(event.row.memo)) }", "event.row.memo"],
  [
    "facts(event: GO) { raw = event.row.alternative boxed = Message.Send(Label(facts.raw)) }",
    "facts.raw",
  ],
  [
    `initial Start
     state Start { on GO -> Done / save(Message.Send(Label(event.row.memo))) }
     final Done`,
    "event.row.memo",
  ],
])("checks the innermost required constructor argument in %s", async (body, path) => {
  const source = `${types}
    newtype Label = string
    data Message { Send(label: Label) }
    machine Wrap {
      events { GO(row: Payload) }
      actions { save(message: Message) }
      ruleset take -> boolean { _ => true }
      ${body}
    }`
  const optional = source.replace("newtype Label = string", "newtype Label = Maybe")
  expect((await validateStatechartSource(optional)).diagnostics).toEqual([])
  expect((await validateStatechartSource(source)).diagnostics).toMatchObject([atPath(source, path)])
})

const checked = `type Maybe = string | undefined
type Row = { memo?: string }
type Payload = { row?: Row }
newtype Saved = Maybe
machine Checked {
  events { GO(payload: Payload) }
  guards { blocked(text: Maybe) }
  actions { show(text: string) observe(text: Maybe) }
  facts(event: GO) { row = event.payload.row label = facts.row.memo saved = Saved(facts.label) }
  ruleset checked(event: GO) -> Option<string> {
    facts.label is string => Option.Some(facts.label)
    _ => Option.None
  }
  initial Start
  state Start {
    on GO [guard blocked(event.payload.row.memo)] -> Skipped
    on GO -> match checked(event) {
      Option.Some(text) => Shown / show(text), observe(facts.saved.value)
      Option.None => Skipped / observe(facts.saved.value)
    }
  }
  final Shown final Skipped
}`

test("the live interpreter preserves missing paths and empty strings in a guarded rule", async () => {
  const live = await loadLiveRules(checked)
  assert(live.ok, JSON.stringify(live.diagnostics))
  for (const row of [undefined, {}, { memo: undefined }, { memo: "" }, { memo: "ok" }]) {
    const payload = row ? { row } : {}
    const trace = live.bundle.evaluateRuleset("checked", {
      context: {},
      event: { type: "GO", payload },
    })
    const text = row?.memo
    expect(trace.facts).toMatchObject({ label: text, saved: { value: text } })
    expect(trace.matchedArms.map((arm) => arm.ruleId)).toEqual([
      text === undefined ? "checked#1" : "checked#0",
    ])
    expect(trace.value).toEqual(
      text === undefined
        ? { _adt: "Option", _tag: "None" }
        : { _adt: "Option", _tag: "Some", value: text },
    )
  }
})

const guarded = `
machine Unavailable {
  events { FOO(row: { n: number } | { m: number }) BAR }
  actions { numberOrMissing(value: number | undefined) rowOrMissing(value: { n: number } | { m: number } | undefined) }
  initial Start
  state Start {
    on FOO -> End / numberOrMissing(event.row.n)
    on BAR -> End / rowOrMissing(event.row)
  }
  final End
}
machine Numeric {
  events { A(row: { n: number }) B(row: { n?: number }) EMPTY }
  actions { observe(value: number | undefined) }
  facts(event: A | B | EMPTY) { n = event.row.n valid = event.type == "A" and Num(facts.n) is Num(_) }
  ruleset read(event: A | B | EMPTY) -> number { facts.n is number => facts.n + 1 _ => 0 }
  initial Start
  state Start { on EMPTY -> End / observe(event.row.n) }
  final End
}
machine MixedValue {
  events { A(row: { n?: number | string }) }
  facts(event: A) { n = event.row.n valid = facts.n is number and Num(facts.n) is Num(_) }
  ruleset read(event: A) -> boolean { facts.n is number and Num(facts.n) is Num(_) => true _ => false }
}`

test("a required record cannot silently inherit an optional field", async () => {
  const source = `type Row = { memo?: string }
    machine M {
      events { GO(row: Row) }
      actions { show(row: { memo: string }) }
      initial Start
      state Start { on GO -> End / show(event.row) }
      final End
    }`
  expect((await validateStatechartSource(source)).diagnostics).toMatchObject([
    atPath(source, "event.row"),
  ])
  expect(
    (await validateStatechartSource(source.replace("memo: string", "memo?: string"))).diagnostics,
  ).toEqual([])
})

test("strict Pure and Effect consumers keep optional facts and only show strings", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(
    join(import.meta.dirname, "optional-values-consumer.mts.txt"),
    "utf8",
  )
  const dest = await compileDualFixture(
    "newtype Num = number\n" + checked + "\n" + guarded,
    onTestFinished,
    consumer,
  )
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
