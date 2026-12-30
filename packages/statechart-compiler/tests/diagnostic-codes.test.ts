import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { EmptyFileSystem, URI } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"
import { createStatechartServices, type Model } from "../src/index.js"

// Each entry points at the last occurrence of its span on the given line.
// In particular, the duplicate pattern is the second one, not the first.
const cases: Record<
  string,
  {
    source: string
    issues: [line: number, span: string, code: string, severity?: "warning"][]
  }
> = {
  "actions.sc": {
    source: `machine Wire {
  events { SEND RETRY }
  internalEvents { DELIVER(text: string) }
  emitted { LOG(text: string) }
  actions { record(text: string) }
  guards { valid(n: number) }
  actors { charge(n: number): Promise<string> }
  initial Start
  state Start {
    entry record
    on SEND | RETRY [guard valid] -> End / /* 📬 */ record(42), emit LOG(9), raise DELIVER("ok", 2)
    invoke charge { onDone -> End }
  }
  final End
}`,
    issues: [
      [10, "record", "action-arity"],
      [11, "guard valid", "guard-arity"],
      [11, "42", "action-argument-type"],
      [11, "9", "event-argument-type"],
      [11, 'raise DELIVER("ok", 2)', "event-arity"],
      [12, "invoke charge { onDone -> End }", "actor-arity"],
    ],
  },
  "types.sc": {
    source: `type Bad = Option<string, number>
type Local = strng
type Public = { key: number }
error Timeout
machine Types {
  context { label: string = true }
  actions { send(msg: string) }
  events { OPEN(x: Public) }
  ruleset fail -> Timeout { _ => Timeout }
  ruleset isLate(x: Timeout) { x is Timeout => true _ => false }
  initial A
  state A { on OPEN -> B(1) / send(event.x.nope) }
  state B(v: string) { on OPEN -> A }
}`,
    issues: [
      [1, "Option", "type-arity"],
      [2, "strng", "unknown-type"],
      [6, "true", "value-type-mismatch"],
      [9, "Timeout", "constructor-parentheses"],
      [10, "Timeout", "pattern-parentheses"],
      [12, "1", "value-type-mismatch"],
      [12, "event.x.nope", "unknown-field"],
    ],
  },
  "branch.sc": {
    source: `data Route { Fast Slow }
machine Branch {
  events { GO }
  ruleset pick -> Route { _ => Route.Fast }
  ruleset maybe -> boolean { true => false }
  ruleset score strategy sum -> number { _ => 1 | true => 2 _ => 3 }
  initial A
  state A { on GO -> match pick { Route.Fast => B | Route.Fast => A } }
  choice B { match pick { Route.Slow => End | Route.Slow => A } }
  final End
}`,
    issues: [
      [5, "maybe", "first-without-fallback", "warning"],
      [6, "| true => 2", "misplaced-rule-fallback", "warning"],
      [6, "_ => 3", "duplicate-rule-fallback", "warning"],
      [8, "Route.Fast", "duplicate-match-arm"],
      [8, "pick", "non-exhaustive-match"],
      [9, "Route.Slow", "duplicate-choice-arm"],
      [9, "pick", "non-exhaustive-choice"],
    ],
  },
  "exported.sc": {
    source: `type Shared = Unknowable
machine Child { input { seed: Result<number> } }`,
    issues: [
      [1, "Unknowable", "unknown-type"],
      [2, "Result", "type-arity"],
    ],
  },
  "nested.sc": {
    source: `newtype Units = number
machine Example {
  events { AGAIN(bag: { memo?: string }) GO(id: string, bag: { memo?: string }) }
  actions { put(item: Units) send(s:string) }
  initial Start
  state Start { on GO | AGAIN -> End / put(Units("bad")), send(event.bag.memo) }
  final End
}`,
    issues: [
      [6, '"bad"', "constructor-argument-type"],
      [6, "event.bag.memo", "possibly-undefined"],
    ],
  },
  "completion.sc": {
    source: `data D { A B }
machine Completion {
  actors { load: D }
  initial Start
  state Start { invoke load { onDone -> match event.output { D.A => Done } } }
  final Done
}`,
    issues: [[5, "event.output", "non-exhaustive-match"]],
  },
  "pattern.sc": {
    source: `data Way { A(k: number) B }
machine Pattern {
 ruleset pick -> Way { _ => Way.B }
 initial C
 choice C { match pick { Way.A(x, extra) => End | _ => End | Way.B => End } }
 final End
}`,
    issues: [
      [5, "extra", "pattern-arity"],
      [5, "| Way.B => End", "unreachable-choice-arm"],
    ],
  },
  "snapshot.sc": {
    source: `machine Snapshot {
  events { GO }
  actions { send(text: string) }
  context { name: string = "a" }
  initial A
  state A { on GO -> Done assign { name = "b" } / send(ctx.name) }
  final Done
}`,
    issues: [[6, "ctx.name", "action-reads-old-value", "warning"]],
  },
  "parent.sc": {
    source: `machine Parent {
 actions { log(x: Shared) }
 initial A
 state A { invoke work: Child(seed: 1) { onDone -> End } }
 final End
}`,
    issues: [
      [2, "Shared", "unknown-type"],
      [4, "invoke work: Child(seed: 1) { onDone -> End }", "type-arity"],
    ],
  },
}

test("LSP and the built CLI report the same codes, severity and UTF-16 spans, including imports", async ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), "sc-diagnostics-"))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  for (const [name, { source }] of Object.entries(cases)) writeFileSync(join(root, name), source)
  const cli = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "../dist/cli/main.mjs"), "validate", root, "--json"],
    { encoding: "utf8" },
  )
  expect(cli.status, cli.stderr).toBe(1)
  const report: { ok: boolean; files: { file: string; diagnostics: unknown[] }[] } = JSON.parse(
    cli.stdout,
  )
  expect(report.ok).toBe(false)
  expect(report.files).toHaveLength(Object.keys(cases).length)
  for (const [name, { source, issues }] of Object.entries(cases)) {
    const doc = await parse(source, {
      documentUri: URI.file(join(root, name)).toString(),
      validation: true,
    })
    expect(doc.parseResult.parserErrors).toEqual([])
    const diagnostics = doc.diagnostics!
    const file = report.files.find((f) => basename(f.file) === name)!
    expect(diagnostics, name).toHaveLength(issues.length)
    expect(file.diagnostics, name).toHaveLength(issues.length)
    const lines = source.split("\n")
    for (const [line, span, code, severity = "error"] of issues) {
      const offset = lines[line - 1]!.lastIndexOf(span)
      expect(offset, span).toBeGreaterThanOrEqual(0)
      const range = {
        start: { line: line - 1, character: offset },
        end: { line: line - 1, character: offset + span.length },
      }
      expect(diagnostics, name).toContainEqual(
        expect.objectContaining({ code, range, severity: severity === "error" ? 1 : 2 }),
      )
      expect(file.diagnostics, name).toContainEqual(
        expect.objectContaining({
          code,
          severity,
          line,
          column: offset + 1,
          endLine: line,
          endColumn: offset + span.length + 1,
        }),
      )
    }
    if (name !== "parent.sc")
      expect((await validateStatechartSource(source)).diagnostics).toEqual(file.diagnostics)
  }
}, 30000)
