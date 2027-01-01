import { assert, expect, test } from "vite-plus/test"
import { createMachine } from "xstate"
import { simulate as runFixture, type Observation } from "../../evals/simulate.js"
import * as browser from "../../src/browser.js"
import { simulateStatechartSource, testStatechartSource } from "../../src/index.js"
import { STATECHART_MCP_TOOLS, StatechartMcpServer } from "../../src/mcp/server.js"

const server = new StatechartMcpServer()
const ready = { state: "A", calls: [] }
const command = { event: { type: "CHECK", n: 41 } }
const steps = Array.from({ length: 120 }, () => command)
const chain = "machine Chain { initial A state A { after 1ms -> B } state B { after 1ms -> A } }"

function policy(arms: number) {
  return `machine Policy {
    events { CHECK(n: number) }
    ruleset permit(event: CHECK) strategy first -> boolean {
      ${Array.from({ length: arms }, (_, i) => `| event.n == ${i} => false`).join("\n")}
      | _ => true
    }
    initial A
    state A { on CHECK [ruleset permit(event)] -> A }
  }`
}

// Exercise the public signatures and both representations of each MCP response.
async function simulate(request: Parameters<typeof simulateStatechartSource>[0]) {
  const { source, ...options } = request
  const report = await simulateStatechartSource(source, options)
  expect(await browser.simulateStatechartSource(request)).toEqual(report)
  const result = await server.callTool("simulate_sc", { ...request })
  expect(result.structuredContent).toEqual(report)
  expect(JSON.parse(result.content[0]!.text)).toEqual(report)
  expect(Boolean(result.isError)).toBe(!report.ok)
  return report
}

test("source and command sizes report the whole request before parsing or echoing it", async () => {
  const options = { maxMachineSteps: 100_000, maxExpressionSteps: 100_000 }
  const oversized = await simulate({ source: "😀".repeat(65_538), steps: [], ...options })
  expect(oversized).toMatchObject({
    ok: false,
    trace: [],
    error: { code: "step-limit", limit: { kind: "source-length", used: 131_076, max: 131_072 } },
  })
  expect(oversized.error).not.toHaveProperty("step")
  expect(oversized).not.toHaveProperty("replay")
  const long = await simulate({ source: "!", steps, maxSteps: 1, ...options })
  expect(long).toMatchObject({
    ok: false,
    trace: [],
    error: { code: "step-limit", step: 2, limit: { kind: "commands", used: 120, max: 1 } },
  })
  expect(long).not.toHaveProperty("replay")
})

test("timer callbacks are cumulative, independently of commands and machine work", async () => {
  const request = {
    source: chain,
    maxSteps: 2,
    steps: [{ advanceMs: 1 }, { advanceMs: 2 }],
    maxMachineSteps: 100_000,
    maxExpressionSteps: 100_000,
  }
  const prefix = [ready, { state: "B", calls: [] }]
  expect(await simulate(request)).toMatchObject({
    ok: false,
    error: { code: "step-limit", step: 2, limit: { kind: "timer-callbacks", used: 3, max: 2 } },
    trace: prefix,
    replay: request,
  })
  expect(await simulate({ ...request, maxSteps: 3 })).toMatchObject({
    ok: true,
    trace: [...prefix, prefix[1]],
  })
  expect(
    await simulate({ source: chain, maxMachineSteps: 1, steps: [{ advanceMs: 1 }] }),
  ).toMatchObject({ ok: true, trace: prefix })
})

test("machine work charges transitions and actions, stops without publishing partial calls", async () => {
  const source = `machine Log {
    events { CHECK(n: number) } actions { log }
    initial A state A { on CHECK / log }
  }`
  const request = {
    source,
    steps: [command, command],
    maxMachineSteps: 3,
    maxExpressionSteps: 100_000,
  }
  const logged = { state: "A", calls: ["log"] }
  expect(await simulate(request)).toMatchObject({
    ok: false,
    error: { code: "step-limit", step: 2, limit: { kind: "machine-steps", used: 4, max: 3 } },
    trace: [ready, logged],
  })
  expect(await simulate({ ...request, maxMachineSteps: 4 })).toMatchObject({
    ok: true,
    trace: [ready, logged, logged],
  })
})

test("raising machine work permits a finite batch beyond the default without charging expressions", async () => {
  const source = `machine Batch {
    events { CHECK(n: number) } actions { log }
    initial A state A { on CHECK / log }
  }`
  const request = {
    source,
    steps: Array.from({ length: 5001 }, () => command),
    maxExpressionSteps: 1,
  }
  const limited = await simulateStatechartSource(request)
  expect(limited.error).toMatchObject({
    code: "step-limit",
    step: 5001,
    limit: { kind: "machine-steps", used: 10_001, max: 10_000 },
  })
  expect(limited.trace).toHaveLength(5001)
  const extended = await browser.simulateStatechartSource({ ...request, maxMachineSteps: 10_002 })
  expect(extended.ok).toBe(true)
  expect(extended.trace).toHaveLength(5002)
  expect(extended.trace.at(-1)).toEqual({ state: "A", calls: ["log"] })
})

test("an internal loop hits the default machine ceiling even with more expression work", async () => {
  const source = `machine Loop {
    events { GO } internalEvents { AGAIN } initial A
    state A { on GO / raise AGAIN on AGAIN / raise AGAIN }
  }`
  const request = { source, steps: [{ event: { type: "GO" } }], maxExpressionSteps: 100_000 }
  expect(await simulate(request)).toMatchObject({
    ok: false,
    error: {
      code: "step-limit",
      step: 1,
      limit: { kind: "machine-steps", used: 10_001, max: 10_000 },
    },
    trace: [ready],
  })
})

const completedRegions = `parallel A {
  region First { initial Done final Done }
  region Second { initial Done final Done }
  onDone -> A reenter
}`
const parallelLoop = `machine P { initial A ${completedRegions} }`
const iterationLimit = { kind: "xstate-iterations", used: 10_001, max: 10_000 }

// Region completion and stabilization consume XState iterations even when
// no StateClause transition, guard or action is taken.
test("a small machine budget can run out before the internal iteration guard", async () => {
  expect(await simulate({ source: parallelLoop, steps: [], maxMachineSteps: 1 })).toMatchObject({
    ok: false,
    error: { code: "step-limit", step: 0, limit: { kind: "machine-steps", used: 2, max: 1 } },
    trace: [],
  })
})

test.each([{}, { maxMachineSteps: 5_000 }, { maxMachineSteps: 10_000 }])(
  "XState iterations stay distinct from cumulative machine work at startup with %j",
  async (options) => {
    expect(await simulate({ source: parallelLoop, steps: [], ...options })).toMatchObject({
      ok: false,
      diagnostics: [],
      error: { code: "step-limit", step: 0, limit: iterationLimit },
      trace: [],
    })
  },
  20_000,
)

test("raising both work budgets preserves the per-event iteration cap and trace prefix", async () => {
  const source = `machine P {
    events { GO }
    initial Idle state Idle { on GO -> A }
    ${completedRegions}
  }`
  expect(
    await simulate({
      source,
      steps: [{ event: { type: "GO" } }],
      maxMachineSteps: 20_000,
      maxExpressionSteps: 20_000,
    }),
  ).toMatchObject({
    ok: false,
    diagnostics: [],
    error: { code: "step-limit", step: 1, limit: iterationLimit },
    trace: [{ state: "Idle", calls: [] }],
  })
}, 20_000)

test("startup work reports step zero with no snapshot for either execution budget", async () => {
  const source = `machine Start {
    actions { log(n: number) }
    initial A state A { entry log(1), log(2) }
  }`
  for (const [kind, options] of [
    ["machine-steps", { maxMachineSteps: 1 }],
    ["expression-steps", { maxExpressionSteps: 1 }],
  ] as const) {
    expect(await simulate({ source, steps: [], ...options })).toMatchObject({
      ok: false,
      error: { code: "step-limit", step: 0, limit: { kind, used: 2, max: 1 } },
      trace: [],
    })
  }
})

test("a failed guard cannot become a fallback transition or an invocation failure", async () => {
  const source = `machine Recover {
    events { CHECK(n: number) }
    actors { pending: Promise<string> }
    ruleset permit(event: CHECK) -> boolean { event.n > 0 => true | _ => false }
    initial A
    state A {
      invoke pending { onError -> Recovered }
      on CHECK [ruleset permit(event)] -> Done
      on CHECK -> Recovered
    }
    final Done
    final Recovered
  }`
  const request = { source, steps: [command], actors: { pending: "pending" } } as const
  expect(await simulate({ ...request, maxExpressionSteps: 1 })).toMatchObject({
    ok: false,
    error: { code: "step-limit", step: 1, limit: { kind: "expression-steps", used: 2, max: 1 } },
    trace: [{ state: "A", calls: ["start:pending"] }],
  })
  expect(await simulate({ ...request, maxExpressionSteps: 5 })).toMatchObject({
    ok: true,
    trace: [
      { state: "A", calls: ["start:pending"] },
      { state: "Done", calls: ["stop:pending"] },
    ],
  })
})

// Native XState can recover a synchronous failure via state.onError. Exercise
// that path without adding a recovery construct to the StateClause language.
test("native recovery cannot commit a snapshot or replace an earlier budget error", () => {
  for (const command of [{ event: { type: "GO" } }, { advanceMs: 0 }]) {
    const limit = new RangeError("work exhausted")
    let exhausted = false
    let handled = false
    function fail(): never {
      exhausted = true
      throw limit
    }
    const fixture = () =>
      createMachine({
        initial: "A",
        states: {
          A: {
            on: { GO: fail },
            after: { 0: fail },
            onError: () => {
              handled = true
              return { target: "Recovered" }
            },
          },
          // Advancing the clock again would hit the timer cap instead.
          Recovered: { after: { 0: { target: "A" } } },
        },
      })
    const trace: Observation[] = []
    expect(() =>
      runFixture(fixture, undefined, [command], {
        trace,
        maxTimers: 1,
        checkWork() {
          if (exhausted) throw limit
        },
      }),
    ).toThrow(limit)
    expect(handled).toBe(true)
    expect(trace).toEqual([ready])
  }
})

test("41 first arms cost 166 steps per event. Only raising the expression budget completes 120 events", async () => {
  const source = policy(41)
  const small = await simulate({ source: policy(1), steps })
  expect(small.ok).toBe(true)
  expect(small.trace).toHaveLength(121)
  const request = { source, steps, maxSteps: 120 }
  const failure = {
    code: "step-limit",
    step: 61,
    limit: { kind: "expression-steps", used: 10_001, max: 10_000 },
  }
  const limited = await simulate(request)
  expect(limited.error).toMatchObject(failure)
  expect(limited.trace).toEqual(small.trace.slice(0, 61))
  expect(
    (await simulate({ ...request, maxSteps: 10_000, maxMachineSteps: 100_000 })).error,
  ).toMatchObject(failure)
  assert(limited.replay)
  const extended = await simulate({ ...limited.replay, maxExpressionSteps: 19_920 })
  expect(extended.ok).toBe(true)
  expect(extended.replay?.maxExpressionSteps).toBe(19_920)
  expect(extended.trace).toEqual(small.trace)
  expect((await simulate({ ...request, maxExpressionSteps: 19_919 })).error).toMatchObject({
    code: "step-limit",
    step: 120,
    limit: { kind: "expression-steps", used: 19_920, max: 19_919 },
  })
  const scenario = { initial: ready, steps: steps.map((step) => ({ ...step, expected: ready })) }
  for (const options of [{}, { maxExpressionSteps: 19_920 }]) {
    const args = { ...scenario, ...options }
    const checked = await testStatechartSource(source, args)
    const expected = "maxExpressionSteps" in options ? extended : limited
    expect(checked.error).toEqual(expected.error)
    expect(checked.trace).toEqual(expected.trace)
    expect(await browser.testStatechartSource({ source, ...args })).toEqual(checked)
    const reply = await server.callTool("test_sc", { source, ...args })
    expect(reply.structuredContent).toEqual(checked)
    expect(JSON.parse(reply.content[0]!.text)).toEqual(checked)
    expect(Boolean(reply.isError)).toBe(!checked.ok)
  }
}, 15_000)

test.each(["maxMachineSteps", "maxExpressionSteps"] as const)(
  "%s is bounded and validated before replay, with the same schema on both tools",
  async (key) => {
    for (const name of ["simulate_sc", "test_sc"]) {
      const tool = STATECHART_MCP_TOOLS.find((tool) => tool.name === name)!
      expect(tool.inputSchema).toMatchObject({
        properties: {
          [key]: { type: "integer", minimum: 1, maximum: 100_000, default: 10_000 },
          maxSteps: { type: "integer", minimum: 1, maximum: 10_000, default: 10_000 },
          steps: { maxItems: 10_000 },
        },
      })
    }
    for (const value of [
      0,
      -1,
      1.5,
      100_001,
      Number.MAX_SAFE_INTEGER,
      NaN,
      Infinity,
      "4",
      null,
      true,
    ]) {
      const request = { source: "!", steps: [], [key]: value }
      const report = await simulateStatechartSource(request)
      expect(report).toMatchObject({
        ok: false,
        trace: [],
        error: { code: "invalid-arguments", message: expect.stringContaining(key) },
      })
      expect(report).not.toHaveProperty("replay")
      expect(
        (await server.callTool("test_sc", { ...request, initial: ready })).structuredContent,
      ).toEqual(report)
    }
  },
)
