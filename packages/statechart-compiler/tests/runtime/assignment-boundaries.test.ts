import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { assert, expect, test } from "vite-plus/test"
import { evalStatechartSource, loadLiveMachine, type LiveDiagnostic } from "../../src/browser.js"
import { compileDualFixture } from "../dual-fixture.js"

// ADR 0028. Only these checked-in, currently legal models reach the emitters.
const label = `machine Label {
  type Text = string
  context { label: Text = "" }
  events { SET(text: Text) }
  output: Text
  ruleset echo(event: SET) { _ => event.text }
  initial Start
  state Start { on SET -> Done assign { label = event.text } }
  final Done output ctx.label
}`

const replace = `machine Replace {
  type Row = { name: string, score: number, note?: string }
  input { seed: Row }
  context { row: Row = input.seed }
  events { SET(next: Row) }
  output: Row
  ruleset copy -> Row { _ => ctx.row }
  initial Start
  state Start { on SET -> Done assign { row = event.next } }
  final Done output ctx.row
}`

const update = `machine Update {
  type Board = { stats: { score: number, cap: number }, tag: string }
  input { seed: Board }
  context { board: Board = input.seed mirror: Board = input.seed previous: number }
  events { SET(next: Board) END }
  actions { read(phase: string, n: number) }
  output: number
  initial Start
  state Start {
    on SET -> Review(ctx.board.stats.score)
      assign { board = event.next, previous = ctx.board.stats.score }
      / read("edge", ctx.board.stats.score)
  }
  state Review(old: number) {
    entry read("arg", input.old), read("entry", ctx.board.stats.score)
    on END -> Done
  }
  final Done output ctx.board.stats.score
}`

const arithmetic = `machine Arithmetic {
  context { n: number = 2 }
  ruleset score { _ => ctx.n + 2 * 3 }
}`

// Compare distinct edges in one microstep with a single writer of the full record.
const regions = `machine Regions {
  type Pair = { score: number, cap: number }
  input { seed: Pair }
  context { row: Pair = input.seed left: number right: number }
  events { BOTH(a: Pair, b: Pair) COMMIT(next: Pair) }
  output: Pair
  initial Both
  parallel Both {
    region one {
      initial A
      state A {
        on BOTH -> X assign { row = event.a, left = ctx.row.score }
        on COMMIT -> X assign { row = event.next, left = ctx.row.score }
      }
      final X
    }
    region two {
      initial B
      state B {
        on BOTH -> Y assign { row = event.b, right = ctx.row.score }
        on COMMIT -> Y assign { right = ctx.row.score }
      }
      final Y
    }
    onDone -> Done
  }
  final Done output ctx.row
}`

// An unqualified two-string call can already have a nominal result.
const existing = `machine Existing {
  ruleset pair -> concat { _ => concat("zone-", "北") }
  initial Done
  final Done
}`

const cli = join(import.meta.dirname, "../../dist/cli/main.mjs")
const noEval = "--disallow-code-generation-from-strings"

const rejected = [
  [
    label.replace("= event.text", '= "zone-" + event.text'),
    "numeric-operand",
    '"zone-"',
    "event.text",
  ],
  [label.replace("= event.text", "= event.text + 1"), "numeric-operand", "event.text"],
  [label.replace("= event.text", "= 1 + event.text"), "numeric-operand", "event.text"],
  [label.replace("= event.text", '= concat("zone-", event.text)'), "unavailable-value", "concat"],
  [arithmetic.replace("n: number", "n: number | string"), "numeric-operand", "ctx.n"],
  [
    label
      .replace("text: Text", "row: { text?: Text }")
      .replace("ruleset echo(event: SET) { _ => event.text }", "")
      .replace("event.text", "event.row.text"),
    "possibly-undefined",
    "event.row.text",
  ],
  [
    replace.replace("= event.next", "= { name: event.next.name, score: 3 }"),
    "assign-record-literal",
    "{ name: event.next.name, score: 3 }",
  ],
  [replace.replace("next: Row", "next: { score: number }"), "value-type-mismatch", "event.next"],
  [
    replace.replace("next: Row", "next: { name: string, score: string }"),
    "value-type-mismatch",
    "event.next",
  ],
  [replace.replace("copy -> Row", "copy"), "ruleset-result-inference", "copy"],
  [replace.replace("= event.next", "= event.next, row = ctx.row"), "duplicate-assignment", "row"],
  [
    update.replace("stats: {", "stats?: {"),
    "possibly-undefined",
    ...Array<string>(5).fill("ctx.board.stats.score"),
  ],
  [
    update.replace("board = event.next", "board.stats.score = event.next.stats.score"),
    "nested-assign-target",
    "board.stats.score",
  ],
  [
    update.replace("board = event.next", "board.stats.score = 3, board.stats.score = 5"),
    "nested-assign-target",
    "board.stats.score",
    "board.stats.score",
  ],
  [
    update.replace("board = event.next", "board.stats.score = 3, board.stats.cap = 5"),
    "nested-assign-target",
    "board.stats.score",
    "board.stats.cap",
  ],
  [
    update.replace("board = event.next", "board = event.next, board.stats.cap = 5"),
    "nested-assign-target",
    "board.stats.cap",
  ],
  [
    update.replace("board = event.next", "board.stats.cap = 5, board = event.next"),
    "nested-assign-target",
    "board.stats.cap",
  ],
] as const

test("invalid expressions and patches fail at the same spans before generation or Live binding", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "assignment-boundaries-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const cases = rejected.map(([source, code, ...spans], index) => {
    // Give every machine its own module-level name for one CLI batch.
    const text = source.replace(/machine \w+/, `machine Probe${index}`)
    const name = `case-${index}.sc`
    writeFileSync(join(dir, name), text)
    return { name, text, code, spans }
  })
  const check = spawnSync(process.execPath, [noEval, cli, "validate", dir, "--json"], {
    encoding: "utf8",
    timeout: 15000,
  })
  expect(check.status, check.stderr).toBe(1)
  const { files }: { files: { file: string; diagnostics: LiveDiagnostic[] }[] } = JSON.parse(
    check.stdout,
  )
  expect(files).toHaveLength(cases.length)
  const out = join(dir, "out")
  const generate = spawnSync(process.execPath, [noEval, cli, "generate", dir, "-d", out], {
    encoding: "utf8",
    timeout: 15000,
  })
  expect(generate.status, generate.stderr).toBe(1)
  expect(existsSync(out)).toBe(false)
  for (const { name, text, code, spans } of cases) {
    const live = await loadLiveMachine(text)
    assert(!live.ok, text)
    const file = files.find((item) => basename(item.file) === name)!
    expect(live.diagnostics, name).toStrictEqual(file.diagnostics)
    expect(generate.stderr).toContain(name)
    const errors = live.errors.filter((issue) => issue.code === code)
    const excerpts = errors.map((d) =>
      text.split("\n")[d.line - 1]!.slice(d.column - 1, d.endColumn - 1),
    )
    expect(excerpts, name).toEqual(spans)
  }
}, 40000)

test("CLI and zero-eval rules preserve arithmetic precedence and refuse implicit conversion", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "assignment-numeric-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "arithmetic.sc")
  writeFileSync(file, arithmetic)
  for (const n of [2, "2"]) {
    const input = { context: { n } }
    const result = spawnSync(
      process.execPath,
      [noEval, cli, "eval", file, "-i", JSON.stringify(input), "--json"],
      { encoding: "utf8", timeout: 15000 },
    )
    expect(result.status, result.stderr).toBe(n === 2 ? 0 : 1)
    const report = await evalStatechartSource(arithmetic, input)
    expect(JSON.parse(result.stdout)).toStrictEqual({ file, ...report })
    if (n === 2)
      expect(report.results.score).toMatchObject({ value: 8, matchedArms: [{ ruleId: "score#0" }] })
    else
      expect(report).toMatchObject({
        ok: false,
        results: {},
        error: expect.stringContaining("(score#0)"),
      })
  }
}, 35000)

test("Pure, Effect and Live agree on construction, replacement, aliases and pre-patch reads", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(join(import.meta.dirname, "assignment-boundaries.mts.txt"), "utf8")
  const dir = await compileDualFixture(
    [
      "error concat(left: string, right: string)",
      arithmetic,
      label,
      replace,
      update,
      regions,
      existing,
    ].join("\n"),
    onTestFinished,
    consumer,
  )
  execFileSync(process.execPath, [noEval, "consumer.mjs"], {
    cwd: dir,
    stdio: "inherit",
    timeout: 20000,
  })
}, 45000)
