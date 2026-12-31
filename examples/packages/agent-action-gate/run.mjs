import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { simulateStatechartSource, testStatechartSource } from "@stateclause/compiler"
import { initial, replay, steps } from "./dist/run/replay.mjs"

const model = new URL("../../models/agent-action-gate/agent-action-gate.sc", import.meta.url)
const source = readFileSync(model, "utf8")
const commands = steps.map(({ command }) => command)
const checks = steps.map(({ command, expected }) => ({ ...command, expected }))

// In-process verification needs only the source and data. It never starts
// the MCP server or calls the host's tools.
const simulated = await simulateStatechartSource(source, { steps: commands })
const checked = await testStatechartSource(source, { initial, steps: checks })
const wrong = { state: "Running", calls: ["applyChange"] }
const denied = await testStatechartSource(source, {
  initial,
  steps: checks.with(1, { ...checks[1], expected: wrong }),
})

// An identical state and action trace must not hide a different rule result.
const route = (value) =>
  testStatechartSource(source, {
    initial,
    steps: [
      { ...commands[0], expected: { ...checks[0].expected, rules: [{ ruleset: "route", value }] } },
    ],
  })
assert.equal((await route("review")).ok, true)
const mismatch = await route("allow")
assert.equal(mismatch.error.code, "assertion-failed")
assert.equal(mismatch.divergence.step, 1)
assert.equal(mismatch.divergence.actual.state, "Pending")
assert.equal(mismatch.divergence.actual.rules[0].value, "review")
for (const report of [simulated, checked]) {
  assert.equal(report.ok, true, report.error?.message)
  assert.deepEqual(report.diagnostics, [])
  assert.deepEqual(report.trace, [initial, ...steps.map((s) => s.expected)])
}
assert.equal(denied.error.code, "assertion-failed")
assert.deepEqual(denied.divergence, { step: 2, expected: wrong, actual: checks[1].expected })
assert.deepEqual(denied.trace, simulated.trace.slice(0, 3))

const trace = replay()
assert.deepEqual(
  trace.map(({ state, calls }) => ({ state, calls })),
  simulated.trace,
)
assert.deepEqual(
  trace.map((s) => s.failures),
  [0, ...steps.map((s) => s.failures)],
)
const audit = trace.map((entry, i) => {
  const command = commands[i - 1]
  const hasId = entry.calls.some((name) =>
    ["preview", "seekApproval", "applyChange"].includes(name),
  )
  assert.deepEqual(entry.ids, hasId ? [command.event.id] : [])
  return { step: i, ...command, ...entry }
})

function describe({ event, advanceMs }) {
  if (event) return [event.type, event.id, event.tool].filter(Boolean).join(" ")
  return advanceMs === undefined ? "start" : "+" + advanceMs + " ms"
}

if (process.argv.includes("--json")) {
  console.log(
    JSON.stringify({ audit, divergence: denied.divergence, ruleDivergence: mismatch.divergence }),
  )
} else {
  console.table(
    audit.map((row) => ({
      input: describe(row),
      state: row.state,
      failures: row.failures,
      calls: row.calls.join(" → "),
      id: row.ids.join(),
    })),
  )
  console.log(
    "Actor and in-process replay agree. Wrong route caught at step 1, false approval at step 2.",
  )
}
