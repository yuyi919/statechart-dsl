import { execFileSync } from "node:child_process"
import { expect, test } from "vite-plus/test"

type Row = {
  event?: { type: string; id: string; tool?: string }
  advanceMs?: number
  state: string
  calls: string[]
  failures: number
  ids: string[]
}

test("Agent Action Gate checks in-process simulation and rule assertions against the generated actor without tool I/O", () => {
  const output = execFileSync(
    process.execPath,
    [
      "--disallow-code-generation-from-strings",
      "examples/packages/agent-action-gate/run.mjs",
      "--json",
    ],
    { encoding: "utf8", timeout: 40_000 },
  )
  const { audit, divergence, ruleDivergence } = JSON.parse(output) as {
    audit: Row[]
    divergence: unknown
    ruleDivergence: unknown
  }
  expect(ruleDivergence).toMatchObject({
    step: 1,
    expected: { state: "Pending", rules: [{ ruleset: "route", value: "allow" }] },
    actual: { state: "Pending", rules: [{ ruleset: "route", value: "review" }] },
  })
  expect(divergence).toEqual({
    step: 2,
    expected: { state: "Running", calls: ["applyChange"] },
    actual: { state: "Pending", calls: ["block"] },
  })
  const executions = audit.filter(
    (s) => s.calls.includes("applyChange") || s.calls.includes("preview"),
  )
  expect(executions.map((s) => [s.calls, s.ids])).toEqual([
    [["applyChange"], ["a"]],
    [["preview"], ["f"]],
    [["preview"], ["h"]],
    [["preview"], ["i"]],
  ])
  expect(audit.filter((s) => s.advanceMs !== undefined)).toMatchObject([
    { advanceMs: 30_000, state: "Ready", failures: 1, calls: ["block"] },
    { advanceMs: 4_999, state: "Cooling", failures: 2, calls: [] },
    { advanceMs: 1, state: "Ready", failures: 0, calls: ["reset"] },
  ])
  expect(audit.find((s) => s.calls.includes("trip"))).toMatchObject({
    event: { type: "FAILED", id: "f" },
    state: "Cooling",
    failures: 2,
    calls: ["recordFailure", "trip"],
  })
  expect(audit.at(-1)).toMatchObject({ state: "Ready", failures: 0 })
}, 45_000)
