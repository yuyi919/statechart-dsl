import { assert, expect, test } from "vite-plus/test"
import {
  analyzeStatechartGrammarCoverage,
  loadLiveRules,
  validateStatechartSource,
} from "../src/browser.js"
import { StatechartMcpServer } from "../src/mcp/server.js"
import { normalizeDiagnostics } from "../src/runtime/diagnostics.js"

const valid = `type User = { name: string }
machine Dispatch {
 events { GO(user: User) STOP(amount: number) }
 actors { fetchUser: Promise<string> }
 actions { save(x: string) }
 guards { valid(x: string) }
 facts { active = event.type == "GO" }
 ruleset choose -> number { | facts.active and event.user.name == "A" => event.amount _ => 0 }
 initial idle
 state idle {
   on GO [valid(event.user.name)] -> idle / save(event)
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
  expect((await validateStatechartSource("machine type {}")).ok).toBe(false)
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
