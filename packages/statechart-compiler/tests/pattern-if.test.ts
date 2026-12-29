import { readFileSync } from "node:fs"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { evalStatechartSource, validateStatechartSource } from "../src/browser.js"
import { createStatechartServices, type Model } from "../src/index.js"

const ticket = readFileSync(
  join(import.meta.dirname, "../../../examples/models/features/pattern-if.sc"),
  "utf8",
)

test("if remains an identifier even next to a pattern with no separator", async () => {
  const source = `machine Probe {
    context { if: number = 1 }
    events { if(if: number) }
    actions { log if done }
    guards { if stable }
    facts { typed = ctx.if is number /* next fact */ if = true }
    ruleset if(event: if) -> boolean {
      event.if is number if facts.if and facts.typed => true
      _ => false
    }
    initial A state A { on if [ruleset if(event)] -> B / if } final B
  }`
  const report = await evalStatechartSource(source, {
    context: { if: 1 },
    event: { type: "if", if: 1 },
  })
  expect(report.diagnostics).toEqual([])
  expect(report.results.if).toMatchObject({ value: true, facts: { typed: true, if: true } })
})

test("legacy pattern where fails at the keyword only, with the rest of the document intact", async () => {
  const legacy = ticket.replace("if text.", "where text.").replace("if code.", "where code.")
  const report = await validateStatechartSource(legacy)
  expect(report.ok).toBe(false)
  expect(report.diagnostics.map((d) => d.code)).toEqual([
    "legacy-pattern-where",
    "legacy-pattern-where",
  ])
  for (const d of report.diagnostics) {
    expect(d.severity).toBe("error")
    expect(d.message).toContain("'if'")
    expect(legacy.split("\n")[d.line - 1]?.slice(d.column - 1, d.column + 4)).toBe("where")
  }
  expect(
    (await evalStatechartSource(legacy, { context: { accepted: null }, event: { type: "SUBMIT" } }))
      .ok,
  ).toBe(false)
  expect((await validateStatechartSource(ticket)).diagnostics).toEqual([])
})

test("an unfinished pattern guard leaves subsequent declarations available to the editor", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(ticket.replace("if code.length <= 8", "if"), { validation: true })
  expect(doc.parseResult.parserErrors.length).toBeGreaterThan(0)
  expect(doc.parseResult.value.machines[0]?.states.map((s) => s.name)).toContain("Done")
  expect(doc.diagnostics?.some((d) => d.code === "legacy-pattern-where")).toBe(false)
})
