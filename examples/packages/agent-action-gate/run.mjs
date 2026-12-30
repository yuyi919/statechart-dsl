import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { initial, replay, steps } from "./dist/run/replay.mjs"

const model = new URL("../../models/agent-action-gate/agent-action-gate.sc", import.meta.url)
const source = readFileSync(model, "utf8")
const commands = steps.map(({ command }) => command)
const checks = steps.map(({ command, expected }) => ({ ...command, expected }))

// Send three independent replays through the installed stdio entry, in order.
function call(id, name, args) {
  return { id, method: "tools/call", params: { name, arguments: { source, ...args } } }
}
const wrong = { state: "Running", calls: ["applyChange"] }
const messages = [
  {
    id: 0,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      clientInfo: { name: "agent-action-gate", version: "1" },
      capabilities: {},
    },
  },
  { method: "notifications/initialized" },
  call(1, "simulate_sc", { steps: commands }),
  call(2, "test_sc", { initial, steps: checks }),
  // The second event approves another ID. An expectation of execution MUST fail here.
  call(3, "test_sc", { initial, steps: checks.with(1, { ...checks[1], expected: wrong }) }),
]
const server = fileURLToPath(import.meta.resolve("@stateclause/compiler/mcp"))
const result = execFileSync(process.execPath, ["--disallow-code-generation-from-strings", server], {
  input: messages.map((m) => JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n").join(""),
  encoding: "utf8",
  timeout: 30_000,
})
const replies = result
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
assert.deepEqual(
  replies.map((r) => r.id),
  [0, 1, 2, 3],
)
const [, simulated, checked, denied] = replies.map((r) => r.result.structuredContent)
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
  console.log(JSON.stringify({ audit, divergence: denied.divergence }))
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
  console.log("Actor, simulate_sc and test_sc agree. False approval caught at step 2.")
}
