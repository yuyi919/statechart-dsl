import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { AnyStateMachine } from "xstate"
import { expect, test } from "vite-plus/test"
import { StatechartMcpServer } from "../src/mcp/server.js"
import { STATECHART_EVAL_CASES } from "../evals/statechart.eval.js"
import { simulate } from "../evals/simulate.js"
import { compileFixture } from "./compile-fixture.js"

const door = STATECHART_EVAL_CASES.find((c) => c.id === "syn-01-minimal-fsm")!.referenceCode
const locked = { state: "locked", calls: [] }
const unlocked = { state: "unlocked", calls: [] }
const unlock = { event: { type: "UNLOCK" } }
const wait = { advanceMs: 29999 }
const tick = { advanceMs: 1 }
const request = { source: door, steps: [unlock, wait, tick] }
const assertion = {
  source: door,
  initial: locked,
  steps: [
    { ...unlock, expected: unlocked },
    { ...wait, expected: locked },
    { ...tick, expected: unlocked },
  ],
}

const server = new StatechartMcpServer()
const model = (name: string) =>
  readFileSync(join(import.meta.dirname, "../../../examples/models", name + ".sc"), "utf8")
const event = (type: string, payload: object = {}) => ({ event: { type, ...payload } })

function call(name: string, args: object) {
  return { method: "tools/call", params: { name, arguments: args } }
}

test("real stdio lists the tools, simulates, reports the first failure and recovers", () => {
  const requests = [
    { method: "initialize", params: { protocolVersion: "2025-03-26" } },
    { method: "tools/list" },
    call("simulate_sc", request),
    call("test_sc", assertion),
    call("simulate_sc", { source: "machine Bad {", steps: [] }),
    call("simulate_sc", { source: door, steps: [{ event: { type: "MISSING" } }] }),
    call("simulate_sc", { ...request, maxSteps: 2 }),
    call("test_sc", { ...assertion, steps: [{ ...unlock, expected: unlocked }] }),
    call("eval_sc_ruleset", { source: door, input: { ctx: {} } }),
    call("validate_sc", { source: door }),
  ]
  const p = spawnSync(
    process.execPath,
    ["--disallow-code-generation-from-strings", join(import.meta.dirname, "../dist/mcp/main.mjs")],
    {
      encoding: "utf8",
      input:
        requests.map((r, id) => JSON.stringify({ jsonrpc: "2.0", id, ...r })).join("\n") + "\n",
      timeout: 15000,
    },
  )
  expect(p.status, p.stderr).toBe(0)
  const responses = p.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
  expect(responses.map((r) => r.id)).toEqual(requests.map((_, id) => id))
  const tools = responses[1].result.tools
  expect(tools).toHaveLength(7)
  for (const name of ["simulate_sc", "test_sc"]) {
    const tool = tools.find((entry: { name: string }) => entry.name === name)
    expect(tool.inputSchema).toMatchObject({
      additionalProperties: false,
      properties: { steps: { type: "array" } },
    })
    expect(tool.inputSchema.required.includes("initial")).toBe(name === "test_sc")
  }
  const response = (id: number, ok: boolean) => {
    const result = responses[id].result
    const payload = JSON.parse(result.content[0].text)
    expect(payload).toEqual(result.structuredContent)
    expect(payload.ok).toBe(ok)
    expect(Boolean(result.isError)).toBe(!ok)
    return payload
  }
  expect(response(2, true)).toMatchObject({
    machineName: "DoorLock",
    trace: [locked, unlocked, unlocked, locked],
    replay: request,
  })
  expect(response(3, false)).toMatchObject({
    error: { code: "assertion-failed" },
    trace: [locked, unlocked, unlocked],
    divergence: { step: 2, expected: locked, actual: unlocked },
    replay: assertion,
  })
  expect(response(4, false)).toMatchObject({
    error: { code: "invalid-source" },
    diagnostics: expect.arrayContaining([expect.objectContaining({ line: 1, severity: "error" })]),
  })
  expect(response(5, false).error).toMatchObject({ code: "invalid-event", step: 1 })
  expect(response(6, false).error.code).toBe("step-limit")
  expect(response(7, true).trace).toEqual([locked, unlocked])
  expect(responses[8].result.isError).toBe(true)
  expect(JSON.parse(responses[9].result.content[0].text).ok).toBe(true)
}, 25000)

async function report(args: Record<string, unknown>, name = "simulate_sc") {
  const result = await server.callTool(name, args)
  const data = JSON.parse(result.content[0]!.text)
  expect(Boolean(result.isError)).toBe(!data.ok)
  return data
}

test("the two documented tool calls round-trip the same trace", async () => {
  const guide = readFileSync(join(import.meta.dirname, "../../../docs/MCP.md"), "utf8")
  const calls = Array.from(guide.matchAll(/```json\s*([\s\S]*?)```/g), ([, json]) =>
    JSON.parse(json!),
  )
  expect(calls).toHaveLength(2)
  const observed = await report(calls[0])
  expect(observed.ok).toBe(true)
  const checked = await report(calls[1], "test_sc")
  expect(checked).toMatchObject({ ok: true, trace: observed.trace })
})

test("test_sc compares startup and returns directly replayable input", async () => {
  const result = await report({ ...assertion, initial: unlocked }, "test_sc")
  expect(result).toMatchObject({
    ok: false,
    divergence: { step: 0, expected: unlocked, actual: locked },
    trace: [locked],
  })
  expect(await report(result.replay, "test_sc")).toEqual(result)
})

test("test_sc bounds nested state assertions before replay", async () => {
  function nested(depth: number) {
    let state: unknown = "locked"
    for (let i = 0; i < depth; i++) state = { child: state }
    return { state, calls: [] }
  }
  // A well-formed assertion of the maximum depth is compared normally.
  expect((await report({ ...assertion, initial: nested(64) }, "test_sc")).error.code).toBe(
    "assertion-failed",
  )
  for (const [step, args] of [
    [0, { ...assertion, initial: nested(65) }],
    [1, { ...assertion, steps: [{ ...unlock, expected: nested(10000) }] }],
  ] as const) {
    const result = await report(args, "test_sc")
    expect(result.error).toMatchObject({ code: "invalid-arguments", step })
    expect(result.trace).toEqual([])
    expect(result).not.toHaveProperty("replay")
  }
})

test("rejects oversized input before echoing replay data or parsing the model", async () => {
  const result = await report({ source: " ".repeat(131073), steps: [] })
  expect(result).toMatchObject({ ok: false, error: { code: "step-limit" }, trace: [] })
  expect(result).not.toHaveProperty("replay")
})

test("cancels timers and observes intermediate deadlines on a single advance", async () => {
  const cancelled = await report({
    source: door,
    steps: [
      unlock,
      { advanceMs: 10000 },
      { event: { type: "LOCK" } },
      unlock,
      { advanceMs: 20000 },
      { advanceMs: 9999 },
      tick,
    ],
  })
  expect(cancelled.trace).toEqual([
    locked,
    unlocked,
    unlocked,
    locked,
    unlocked,
    unlocked,
    unlocked,
    locked,
  ])
  const chain = `machine Chain {
    actions { started leave begin finish }
    initial a
    state a { entry started exit leave after 100ms -> b / begin }
    state b { after 100ms -> c / finish }
    final c
  }`
  const result = await report({ source: chain, steps: [{ advanceMs: 200 }] })
  expect(result.trace).toEqual([
    { state: "a", calls: ["started"] },
    { state: "c", calls: ["leave", "begin", "finish"] },
  ])
})

test("infinite immediate timer chains cannot hold the server and a later run starts fresh", async () => {
  const source = "machine Cycle { initial a state a { after 0ms -> b } state b { after 0ms -> a } }"
  const result = await report({ source, steps: [{ advanceMs: 0 }], maxSteps: 4 })
  expect(result).toMatchObject({
    ok: false,
    error: { code: "step-limit", step: 1 },
    trace: [{ state: "a", calls: [] }],
  })
  expect((await report(request)).trace).toEqual([locked, unlocked, unlocked, locked])
})

test("a self-raising internal event also consumes the machine work budget", async () => {
  const source = `machine Recur {
    events { GO } internalEvents { AGAIN } initial A
    state A { on GO / raise AGAIN on AGAIN / raise AGAIN }
  }`
  expect(await report({ source, steps: [event("GO")] })).toMatchObject({
    ok: false,
    error: { code: "step-limit", step: 1 },
    trace: [{ state: "A", calls: [] }],
  })
})

test("the offline clock and entry actions follow shallow and deep history", async () => {
  const { trace } = await report({
    source: model("features/document-editor"),
    steps: [
      ...["REVIEW", "RESTART", "PAUSE", "RESUME_STEP", "PAUSE", "RESUME_PAGE"].map((e) => event(e)),
      { advanceMs: 240000 },
      { advanceMs: 60000 },
    ],
  })
  const write = { Active: { Draft: "Write" } }
  const review = { state: { Active: { Draft: "Check" } }, calls: ["review"] }
  const paused = { state: "Paused", calls: [] }
  expect(trace).toEqual([
    { state: write, calls: [] },
    review,
    review,
    paused,
    review,
    paused,
    { state: write, calls: [] },
    { state: write, calls: ["warn"] },
    paused,
  ])
})

test("built-in and model predicates short-circuit before the host guard", async () => {
  const deposit = async (sealed: boolean, width: number, height: number) => {
    const { trace } = await report({
      source: model("features/parcel-locker"),
      steps: [event("DEPOSIT", { sealed, width, height, locker: "A" })],
      guards: { available: true },
    })
    return trace[1]
  }
  const rejected = { state: "Rejected", calls: [] }
  expect(await deposit(false, 1, 2)).toEqual(rejected)
  expect(await deposit(true, 0, 2)).toEqual(rejected)
  expect(await deposit(true, 1, 61)).toEqual(rejected)
  expect(await deposit(true, 1, 60)).toEqual({ state: "Stored", calls: ["available:true"] })
})

const gate = `type Ticket = { allowed: boolean, seq: number }
machine Gate {
  events { OPEN(ticket: Ticket) CLOSE }
  actions { leave audit(seq:number) notify enter }
  guards { locked permit(allowed:boolean) { allowed } }
  actors { monitor: Promise<string> }
  initial closed
  state closed {
    exit leave
    on OPEN [guard locked] -> closed
    on OPEN [guard permit(event.ticket.allowed)] -> opened / audit(event.ticket.seq), notify
  }
  state opened {
    entry enter
    invoke monitor { onDone -> closed }
    on CLOSE -> closed
  }
}`

test("the same data trace matches a trusted generated Actor, including guard order and cancellation", async () => {
  const { implementGate } = await compileFixture<{
    implementGate(this: void, impl: object): AnyStateMachine
  }>(gate)
  const steps = [
    event("OPEN", { ticket: { allowed: false, seq: 0 } }),
    event("OPEN", { ticket: { allowed: true, seq: 1 } }),
    event("CLOSE"),
  ]
  const { trace } = simulate(
    (record) =>
      implementGate({
        guards: {
          locked() {
            record("locked:false")
            return false
          },
          permit(b: boolean) {
            record("permit:" + b)
            return b
          },
        },
        actions: {
          leave: () => record("leave"),
          audit: () => record("audit"),
          notify: () => record("notify"),
          enter: () => record("enter"),
        },
        actors: {
          monitor(signal: AbortSignal) {
            record("start:monitor")
            signal.addEventListener("abort", () => record("stop:monitor"))
            return new Promise(() => {})
          },
        },
      }),
    undefined,
    steps,
  )
  expect(trace[2]).toEqual({
    state: "opened",
    calls: ["locked:false", "permit:true", "leave", "audit", "notify", "enter", "start:monitor"],
  })
  const args = { source: gate, guards: { locked: false }, actors: { monitor: "pending" }, steps }
  expect(await report(args)).toMatchObject({ ok: true, trace })
  const check = {
    ...args,
    initial: trace[0],
    steps: steps.map((step, i) => ({ ...step, expected: trace[i + 1] })),
  }
  expect(await report(check, "test_sc")).toMatchObject({ ok: true, trace })
  const wrong = { ...trace[2]!, calls: ["notify", "audit"] }
  check.steps[1]!.expected = wrong
  expect(await report(check, "test_sc")).toMatchObject({
    ok: false,
    trace: trace.slice(0, 3),
    divergence: { step: 2, expected: wrong, actual: trace[2] },
  })
  const veto = await report({ ...args, guards: { locked: false, permit: false } })
  expect(veto.trace[2]).toEqual({ state: "closed", calls: ["locked:false", "permit:false"] })
})

test("missing required hook values fail exactly where the generated Actor would fail", async () => {
  const source = `machine Hooks {
    events { A(text:string) B }
    actions { log(text:string) }
    initial S
    state S { on A | B -> T }
    state T { entry log(event.text) }
  }`
  const { implementHooks } = await compileFixture<{
    implementHooks(this: void, impl: object): AnyStateMachine
  }>(source)
  const run = (steps: ReturnType<typeof event>[]) =>
    simulate(
      (record) => implementHooks({ actions: { log: () => record("log") } }),
      undefined,
      steps,
    )
  const steps = [event("A", { text: "present" })]
  expect((await report({ source, steps })).trace).toEqual(run(steps).trace)
  const message = "Missing required value: Hooks.log event.text"
  expect(() => run([event("B")])).toThrow(message)
  expect(await report({ source, steps: [event("B")] })).toMatchObject({
    ok: false,
    error: { code: "simulation-failed", message, step: 1 },
    trace: [{ state: "S", calls: [] }],
  })
})

test("typed public events and typed startup fields use the existing payload reader", async () => {
  const args = { source: gate, guards: { locked: false }, actors: { monitor: "pending" } }
  for (const ticket of [undefined, {}, { allowed: true, seq: "1" }, { allowed: 1, seq: 1 }]) {
    const res = await report({ ...args, steps: [event("CLOSE"), event("OPEN", { ticket })] })
    expect(res).toMatchObject({
      ok: false,
      error: { code: "invalid-event", step: 2, message: expect.stringContaining("event.ticket") },
    })
    expect(res.trace).toHaveLength(2)
  }
  const source = model("features/rule-inputs")
  for (const input of [
    {},
    { policy: { enabled: true } },
    { policy: { enabled: "yes", limit: 1 } },
    { args: {} },
  ]) {
    expect(await report({ source, input, steps: [] })).toMatchObject({
      ok: false,
      error: { code: "invalid-input" },
    })
  }
  for (const [enabled, total, state] of [
    [true, 12, "Approved"],
    [true, 15, "Review"],
    [false, 1, "Paused"],
  ] as const) {
    for (const name of ["APPLY", "RETRY"]) {
      const result = await report({
        source,
        input: { policy: { enabled, limit: 12 } },
        steps: [event(name, { total })],
      })
      expect(result.trace?.at(-1)?.state).toBe(state)
    }
  }
})

test("optional event facts, pattern guards, rule arguments and lifecycle choice run offline", async () => {
  const source = model("features/optional-events")
  for (const [step, state] of [
    [event("BID", { amount: 49 }), "Declined"],
    [event("REVISE", { amount: 51 }), "Sold"],
    [{ advanceMs: 100 }, "Sold"],
  ] as const)
    expect((await report({ source, steps: [step] })).trace[1].state).toBe(state)
})

test("state input, ruleset guards and arithmetic reserve a point for PatrolBot's return", async () => {
  const res = await report({
    source: model("patrol-bot/patrol-bot"),
    guards: { online: true, locked: false },
    actors: { probe: "pending" },
    steps: [
      "START",
      "PROBE_A",
      "CANCEL",
      "PROBE_B",
      "CANCEL",
      "PROBE_A",
      "CANCEL",
      "PROBE_B",
      "RETURN",
    ].map((type) => event(type)),
  })
  expect(res.trace).toEqual([
    { state: "Docked", calls: [] },
    { state: "Ready", calls: ["online:true", "locked:false"] },
    ...Array(3)
      .fill([
        { state: "Scanning", calls: ["start:probe"] },
        { state: "Ready", calls: ["stop:probe"] },
      ])
      .flat(),
    { state: "Ready", calls: [] },
    { state: "Home", calls: [] },
  ])
})

test("parallel state values round-trip through assertions", async () => {
  const source = model("basics/checkout-parallel")
  const steps = [event("PAY_OK"), event("SHIP_OK")]
  const { trace } = await report({ source, steps })
  expect(trace[1].state).toEqual({ active: { payment: "paid", shipping: "preparing" } })
  expect(
    await report(
      {
        source,
        initial: trace[0],
        steps: steps.map((step, i) => ({ ...step, expected: trace[i + 1] })),
      },
      "test_sc",
    ),
  ).toMatchObject({ ok: true, trace })
})

test("only the machine can raise internal events or emit notices", async () => {
  const source = `machine Relay {
    events { GO } actions { send } internalEvents { STEP } emitted { SEEN }
    initial A state A { on GO -> B / raise STEP }
    state B { on STEP -> Done / send, emit SEEN } final Done
  }`
  const out = await report({ source, steps: [event("GO")] })
  expect(out.trace[1]).toEqual({ state: "Done", calls: ["raise:STEP", "send", "emit:SEEN"] })
  for (const type of ["STEP", "SEEN", "xstate.after"])
    expect(await report({ source, steps: [event(type)] })).toMatchObject({
      ok: false,
      error: { code: "invalid-event", step: 1 },
    })
})

test("named after and timeout delays, sibling states, and multiple machine selection", async () => {
  const source = `machine Double {
    delays { short }
    initial A state A { after short -> B } state B { timeout short -> Done } final Done
  }`
  const res = await report({
    source: source + "\n" + door,
    machine: "Double",
    delays: { short: 10 },
    steps: [{ advanceMs: 19 }, { advanceMs: 1 }],
  })
  expect(res.trace.map((o: { state: string }) => o.state)).toEqual(["A", "B", "Done"])
})

test.each([
  [{ source: "type T = string" }, "machine-required"],
  [{ source: door + "\nmachine Second {}" }, "machine-required"],
  [{ machine: "Other" }, "unknown-machine"],
  [{ source: "machine M { initial Missing state A {} }" }, "invalid-source"],
  [{ source: "machine M {}" }, "unsupported-feature"],
  [{ source: gate }, "missing-binding"],
  [{ guards: { locked: true } }, "invalid-arguments"],
  [{ source: gate, guards: { locked: "true" } }, "invalid-arguments"],
  [{ source: gate, actors: { monitor: "script" } }, "invalid-arguments"],
  [
    {
      source:
        "machine Child { initial A state A {} } machine Parent { initial A state A { invoke job: Child() {} } }",
      machine: "Parent",
    },
    "unsupported-feature",
  ],
  [{ arg: 1 }, "invalid-arguments"],
  [{ args: {} }, "invalid-arguments"],
  [{ steps: [{ event: { type: "LOCK" }, advanceMs: 1 }] }, "invalid-arguments"],
  [{ steps: [{ advanceMs: -1 }] }, "invalid-arguments"],
  [{ steps: [{ advanceMs: 0.5 }] }, "invalid-arguments"],
  [{ steps: [{ advanceMs: Number.MAX_SAFE_INTEGER }, { advanceMs: 1 }] }, "invalid-arguments"],
  [{ steps: [{ event: "UNLOCK" }] }, "invalid-event"],
  [{ steps: [{ ...unlock, expected: unlocked }] }, "invalid-arguments"],
  [{ maxSteps: 0 }, "invalid-arguments"],
  [{ maxSteps: 10001 }, "invalid-arguments"],
  [{ steps: [{ code: "console.log(1)" }] }, "invalid-arguments"],
] as const)("rejects %j as %s", async (bad, code) => {
  const result = await report({ ...request, ...bad })
  expect(result).toMatchObject({ ok: false, error: { code } })
})

test("require a full expected observation at startup and every test step", async () => {
  for (const bad of [
    request,
    { ...request, initial: locked },
    { ...assertion, initial: { state: "closed", calls: [1] } },
  ]) {
    expect(await report(bad, "test_sc")).toMatchObject({
      ok: false,
      error: { code: "invalid-arguments" },
    })
  }
})

test("numerical failures retain the source offset and completed prefix", async () => {
  const source = `machine Ratio { events { GO } context { n:number=0 } initial A state A { on GO -> A assign {n= 2 / ctx.n} } }`
  expect(await report({ source, steps: [event("GO")] })).toMatchObject({
    ok: false,
    error: {
      code: "simulation-failed",
      step: 1,
      message: expect.stringMatching(/Division by zero.*line 1, offset/),
    },
    trace: [{ state: "A", calls: [] }],
  })
})
