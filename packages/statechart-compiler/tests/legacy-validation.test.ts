import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem, URI, type ValidationAcceptor } from "langium"
import { NodeFileSystem } from "langium/node"
import { assert, expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"
import { createStatechartServices, type Model, StatechartValidator } from "../src/index.js"
import { isCallOrPathValue } from "../src/language/generated/ast.js"
import { normalizeDiagnostics } from "../src/runtime/diagnostics.js"

// Characterize the legacy boundary in DRAFT-12, including separate validators at the same span.
type Issue = [span: string, message: unknown, details?: { code?: string; severity?: "warning" }]
function expected(source: string, issues: Issue[]) {
  return issues.map(([span, message, details]) => {
    const offset = source.indexOf(span)
    expect(offset).toBeGreaterThanOrEqual(0)
    const before = source.slice(0, offset)
    const line = before.split("\n").length
    const column = offset - before.lastIndexOf("\n")
    return {
      severity: "error",
      message,
      ...details,
      line,
      column,
      endLine: line,
      endColumn: column + span.length,
    }
  })
}

async function check(source: string, ...issues: Issue[]) {
  const { diagnostics } = await validateStatechartSource(source)
  expect(diagnostics, source).toStrictEqual(expected(source, issues))
}

const legacy = `machine M {
  events { GO(n: number, text: string) OTHER(extra: string) }
  context { label: string = 1 }
  actions { show(s: string) }
  guards { ok }
  initial Start
  state Start {
    entry show(2)
    on GO [guard ok] -> Done / show(event.n)
    on OTHER -> Done / show(3)
  }
  final Done
}`

const mismatch = (value: string, code = "action-argument-type"): Issue => [
  value,
  `Value '${value}' is not assignable to type 'string'.`,
  { code },
]
const initializer = mismatch("1", "value-type-mismatch")

test("guard grouping, declarations and inputs enable distinct sets of checks", async () => {
  await check(legacy)
  await check(legacy.replace("[guard ok]", "[(guard ok)]"), mismatch("event.n"), mismatch("3"))
  const all = [initializer, mismatch("2"), mismatch("event.n"), mismatch("3")]
  await check("error Timeout\n" + legacy, ...all)
  await check("type Unused = Option<string>\n" + legacy, ...all)
  await check(legacy.replace("initial", "input { n: number } initial"), initializer)
  await check(
    legacy.replace("Done / show(3)", "Done assign { label = event.extra } / show(ctx.label)"),
    initializer,
    [
      "ctx.label",
      expect.stringContaining("reads the old value"),
      { severity: "warning", code: "action-reads-old-value" },
    ],
  )
})

test("arithmetic only enables full checks for its enclosing call or default", async () => {
  await check(
    legacy.replace("show(event.n)", "show(event.n / 0), show(4)"),
    ["0", expect.stringContaining("Division by zero"), { code: "division-by-zero" }],
    mismatch("event.n / 0"),
  )
  await check(legacy.replace("= 1", "= 1 + 2"), [
    "1 + 2",
    expect.stringContaining("context defaults"),
    { code: "static-numeric-expression" },
  ])
})

test("a missing field can belong to the event pass, the value pass, or both", async () => {
  const clean = legacy
    .replace("= 1", '= ""')
    .replace("show(2)", 'show("")')
    .replace("show(3)", 'show("")')
  const extra = clean.replace("event.n", "event.extra")
  await check(extra, [
    "event.extra",
    expect.stringContaining("may be undefined"),
    { code: "possibly-undefined" },
  ])
  await check(extra.replace("[guard ok]", "[(guard ok)]"), [
    "event.extra",
    "Unknown field 'event.extra'.",
    { code: "unknown-field" },
  ])
  const missing = clean.replace("event.n", "event.bad")
  const global: Issue = [
    "event.bad",
    "Unknown event field 'event.bad' in machine 'M'.",
    { code: "unknown-event-field" },
  ]
  const local: Issue = ["event.bad", "Unknown field 'event.bad'.", { code: "unknown-field" }]
  await check(missing, global)
  await check(missing.replace("[guard ok]", "[(guard ok)]"), local)
  await check("error Timeout\n" + missing, local, global)
  const init = clean.replace('= ""', "= event.bad").replace("event.n", "event.text")
  const unavailable: Issue = [
    "event.bad",
    "Unknown or unavailable value 'event.bad'.",
    { code: "unavailable-value" },
  ]
  await check(init, global)
  await check(init.replace("initial", "input { n: number } initial"), unavailable)
  await check("error Timeout\n" + init, unavailable, global)
})

test("direct validator calls with a reused acceptor see the current AST", () => {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const source = "machine M { context { ok: number = 1 } ruleset r -> number { _ => ctx.ok } }"
  const machine = Statechart.parser.LangiumParser.parse<Model>(source).value.machines[0]!
  const validator = new StatechartValidator()
  const errors: string[] = []
  const accept: ValidationAcceptor = (_, message) => errors.push(message)
  validator.checkEventFields(machine, accept)
  expect(errors).toEqual([])
  const value = machine.rulesets[0]?.arms[0]?.result
  assert(isCallOrPathValue(value))
  value.path = "event.bad"
  validator.checkEventFields(machine, accept)
  expect(errors).toEqual(["Unknown event field 'event.bad' in machine 'M'."])
  errors.length = 0
  value.path = "ctx.ok"
  validator.checkEventFields(machine, accept)
  expect(errors).toEqual([])
})

test("editing a child output alias and recovering a parent rechecks the same workspace", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-legacy-"))
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }))
  const { DocumentBuilder, LangiumDocuments } =
    createStatechartServices(NodeFileSystem).shared.workspace
  const main = URI.file(join(dir, "main.sc"))
  const worker = URI.file(join(dir, "worker.sc"))
  const types = URI.file(join(dir, "types.sc"))
  const invoke = "invoke job: Worker { onDone -> Done / show(event.output) }"
  const parent = legacy.replace("on GO [guard ok] -> Done / show(event.n)", invoke)
  writeFileSync(main.fsPath, parent)
  writeFileSync(
    worker.fsPath,
    "machine Worker { context { v: Kind } output: Kind initial End final End output ctx.v }",
  )
  writeFileSync(types.fsPath, "type Kind = string")
  await DocumentBuilder.update([main, worker, types], [])
  const init = initializer
  const child: Issue = [
    "event.output",
    expect.stringMatching(/not assignable.*string.*job: Worker.*worker\.sc/),
    { code: "action-argument-type" },
  ]
  function verify(...issues: Issue[]) {
    const doc = LangiumDocuments.getDocument(main)!
    expect(normalizeDiagnostics(doc)).toStrictEqual(expected(doc.textDocument.getText(), issues))
  }
  verify(init)
  writeFileSync(types.fsPath, "type Kind = number")
  await DocumentBuilder.update([types], [])
  verify(init, child)
  writeFileSync(main.fsPath, parent.replace("show(2)", "show(2"))
  await DocumentBuilder.update([main], [])
  verify(["invoke", expect.stringContaining("Expecting token")])
  writeFileSync(main.fsPath, parent)
  await DocumentBuilder.update([main], [])
  verify(init, child)
  rmSync(types.fsPath)
  await DocumentBuilder.update([], [types])
  verify(
    [
      invoke,
      expect.stringMatching(/Invalid child signature.*worker\.sc.*Unknown type 'Kind'/),
      { code: "unknown-type" },
    ],
    init,
  )
  writeFileSync(types.fsPath, "type Kind = string")
  await DocumentBuilder.update([types], [])
  verify(init)
})
