import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { assert, expect, test, vi } from "vite-plus/test"
import { analyzeStatechartSource, outlineStatechartSource } from "../../src/browser.js"
import * as ir from "../../src/ir/lower.js"

test("invalid syntax, an unresolved edge and a missing graph never become empty successes", async () => {
  for (const text of [
    "machine Broken { initial A state A { on",
    "machine Valid { initial A final A } machine Bad { events { E } initial A state A { on E -> Missing } }",
    "machine Bad { context { n: Missing = false } }",
  ]) {
    const report = await analyzeStatechartSource(text)
    expect(report).toMatchObject({
      schemaVersion: 1,
      ok: false,
      view: null,
      effectsExecuted: false,
      error: { code: "invalid-source" },
    })
    expect(report.errorCount).toBeGreaterThan(0)
    expect(report.diagnostics.some((d) => d.severity === "error" && d.line && d.column)).toBe(true)
  }
  expect(await analyzeStatechartSource("type ID = string")).toMatchObject({
    ok: false,
    view: null,
    error: { code: "no-machine" },
    diagnostics: [{ code: "no-machine" }],
  })
  expect(await analyzeStatechartSource("machine M { initial A state A }")).toMatchObject({
    ok: true,
    warningCount: 1,
    diagnostics: [{ code: "dead-end-state" }],
    view: { machines: [{ states: [{ path: "A", transitions: [] }] }] },
  })
  const valid = "machine A { initial Done final Done } machine B { ruleset ready { _ => true } }"
  const result = await analyzeStatechartSource(valid)
  assert(result.ok)
  expect(result.view.machines).toMatchObject([
    { states: [{ path: "Done", transitions: [] }] },
    { states: [], rulesets: [{ name: "ready" }] },
  ])
  expect((await outlineStatechartSource(valid)).machines[0]!.structure.dataOnly).toBe(true)
})

test("a lowering failure reports incomplete representation, and the next request still works", async () => {
  const source = "machine M { initial A final A }"
  const lower = vi.spyOn(ir, "compileModuleIR").mockImplementationOnce(() => {
    throw new Error("unrepresentable branch")
  })
  try {
    expect(await analyzeStatechartSource(source)).toMatchObject({
      ok: false,
      view: null,
      error: { code: "unsupported-structure" },
      errorCount: 1,
      diagnostics: [
        {
          severity: "error",
          code: "unsupported-structure",
          line: 1,
          message: expect.stringContaining("unrepresentable branch"),
        },
      ],
    })
    expect((await analyzeStatechartSource(source)).ok).toBe(true)
  } finally {
    lower.mockRestore()
  }
})

test("region paths disambiguate same-name states, preserving grouped events and completion", async () => {
  const report = await analyzeStatechartSource(`machine Work {
    events { GO }
    internalEvents { START }
    initial Fork
    parallel Fork {
      region A { initial Open state Open { on GO | START -> Done } final Done }
      region B { initial Open state Open { on GO -> Done } final Done }
      onDone -> End
    }
    final End
  }`)
  assert(report.ok, JSON.stringify(report.diagnostics))
  const fork = report.view.machines[0]!.states[0]!
  const [a, b] = fork.children
  expect(a?.children[0]).toMatchObject({
    path: "Fork.A.Open",
    transitions: [
      { kind: "event", event: "GO", target: "Fork.A.Done" },
      { kind: "event", event: "START", target: "Fork.A.Done" },
    ],
  })
  expect(b?.children[0]).toMatchObject({
    path: "Fork.B.Open",
    transitions: [{ event: "GO", target: "Fork.B.Done" }],
  })
  expect(fork.onDone).toMatchObject([{ target: "End" }])
})

test("invocation outcomes, guarded wildcards, history and targetless timers remain visible", async () => {
  async function states(example: string) {
    const path = resolve(
      import.meta.dirname,
      "../../../../examples/models/features",
      example + ".sc",
    )
    const report = await analyzeStatechartSource(readFileSync(path, "utf8"))
    assert(report.ok, JSON.stringify(report.diagnostics))
    return report.view.machines[0]!.states
  }
  const [checking, availability] = await states("stock-reservation")
  const branches = checking!.invokes[0]!.branches
  expect(branches[0]!.match?.arms.map((a) => a.target)).toEqual([
    "Reserved",
    "Availability",
    "Refused",
  ])
  expect(branches[1]).toMatchObject({ kind: "onError", target: "Offline" })
  expect(availability!.choice?.arms).toMatchObject([
    { pattern: { kind: "wildcard" }, where: { kind: "compare" }, target: "Partial" },
    { pattern: { kind: "wildcard" }, target: "SoldOut" },
  ])
  const [active] = await states("document-editor")
  expect(active!.children[1]!.history).toEqual({ mode: "deep", target: "Active.Draft" })
  expect(active!.transitions.slice(-2)).toMatchObject([
    { kind: "after", delayMs: 240000, actions: [{ name: "warn" }] },
    { kind: "timeout", delayMs: 300000, target: "Paused" },
  ])
  expect(active!.transitions.at(-2)).not.toHaveProperty("target")
})

test("an omitted edge or match arm gives a located diagnostic instead of a partial view", async () => {
  const source = `machine M {
    events { GO }
    ruleset route { _ => true }
    initial A
    state A { on GO -> match route { | true => B | _ => A } }
    final B
  }`
  const compile = ir.compileModuleIR
  const lower = vi.spyOn(ir, "compileModuleIR")
  try {
    for (const part of ["edge", "arm"]) {
      lower.mockImplementationOnce((model) => {
        const result = compile(model)
        const edges = result.machines[0]!.states[0]!.transitions
        if (part === "edge") edges.pop()
        else if (edges[0]?.kind === "match") edges[0].arms.pop()
        return result
      })
      expect(await analyzeStatechartSource(source)).toMatchObject({
        ok: false,
        view: null,
        diagnostics: [{ code: "unsupported-structure", line: 5 }],
      })
    }
  } finally {
    lower.mockRestore()
  }
})

test("explicit absence is a rule pattern, and an inferred initial has no invented reference", async () => {
  const text = readFileSync(
    resolve(import.meta.dirname, "../../../../examples/models/features/optional-events.sc"),
    "utf8",
  )
  const report = await analyzeStatechartSource(text)
  assert(report.ok, JSON.stringify(report.diagnostics))
  const [bid] = report.view.machines
  const [rule] = bid!.rulesets
  expect(rule!.arms.map((arm) => arm.wildcard)).toEqual([false, false, false])
  const first = rule!.arms[0]!
  assert(!first.wildcard)
  const { start, end } = first.conditionSource
  expect(text.slice(start, end)).toBe("Some(event) if facts.valid and event.amount >= reserve")
  expect(first.condition).toMatchObject({ kind: "is", where: { kind: "and" } })
  expect(bid!.states[0]!.transitions.slice(0, 2)).toMatchObject([
    { event: "BID", optionalInput: "some" },
    { event: "REVISE", optionalInput: "some" },
  ])
  expect(bid!.states[1]!.choice?.optionalInput).toBe("none")
  const implicit = await analyzeStatechartSource(
    "machine M { initial Top state Top { final Leaf } }",
  )
  assert(implicit.ok)
  const top = implicit.view.machines[0]!.states[0]!
  expect(top.initial).toBe("Leaf")
  expect(top).not.toHaveProperty("initialSource")
})

test("ordered guarded handlers retain both host and pure conditions before the fallback", async () => {
  const text = readFileSync(
    resolve(import.meta.dirname, "../../../../examples/models/features/expense-review.sc"),
    "utf8",
  )
  const report = await analyzeStatechartSource(text)
  assert(report.ok)
  const machine = report.view.machines[0]!
  expect(machine.facts[0]!.expr).toMatchObject({ kind: "compare", op: ">" })
  const handlers = machine.states[0]!.transitions
  expect(handlers).toMatchObject([
    {
      event: "SUBMIT",
      guard: { kind: "or", left: { name: "isLocked" }, right: { kind: "not" } },
      target: "Blocked",
    },
    { event: "SUBMIT", guard: { kind: "ruleset", name: "needsReview" }, target: "Manual" },
    { event: "SUBMIT", target: "Approved" },
  ])
  expect(handlers[2]).not.toHaveProperty("guard")
})
