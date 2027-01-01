import { assert, expect, test } from "vite-plus/test"
import { simulateStatechartSource, testStatechartSource } from "../src/browser.js"
import { StatechartMcpServer } from "../src/mcp/server.js"

const source = `data Decision { Pass(limit: number) Reject }
machine Policy {
  context { limit: number = 10 }
  events { CHECK(amount: number) }
  ruleset enabled -> boolean { _ => true }
  ruleset route(event: CHECK) -> Decision {
    event.amount <= ctx.limit => Decision.Pass(ctx.limit)
    _ => Decision.Reject
  }
  initial Ready
  state Ready {
    on CHECK [not ruleset enabled] -> Done
    on CHECK -> match route(event) {
      Decision.Pass(n) => Done assign { limit = n + 1 }
      Decision.Reject => Done
    }
  }
  final Done
}`
const initial = { state: "Ready", calls: [] }
const event = { type: "CHECK", amount: 10 }
const rules = [
  { ruleset: "enabled", value: true },
  { ruleset: "route", value: { limit: 10, _tag: "Pass", _adt: "Decision" } },
]
const expected = { state: "Done", calls: [], rules }
const scenario = { initial, steps: [{ event, expected }] }

test("in-process replay compares actual ordered guard and match decisions, before assign", async () => {
  const plain = await simulateStatechartSource(source, { steps: [{ event }] })
  expect(plain.trace).toEqual([initial, { state: "Done", calls: [] }])
  const traced = await simulateStatechartSource({ source, traceRules: true, steps: [{ event }] })
  expect(traced.trace).toEqual([{ ...initial, rules: [] }, expected])
  const passed = await testStatechartSource(source, scenario)
  expect(passed).toMatchObject({ ok: true, trace: [initial, expected] })
  assert(passed.replay)
  expect(await testStatechartSource(passed.replay)).toEqual(passed)
  const wrong = source.replace("<= ctx.limit", "< ctx.limit")
  const failure = await testStatechartSource({ source: wrong, ...scenario })
  expect(failure).toMatchObject({
    ok: false,
    error: { code: "assertion-failed", step: 1 },
    divergence: {
      expected,
      actual: {
        state: "Done",
        calls: [],
        rules: [rules[0], { ruleset: "route", value: { _adt: "Decision", _tag: "Reject" } }],
      },
    },
  })
  expect(failure.diagnostics).toEqual([])
})

test("MCP returns the same structured results for static checks and offline scenarios", async () => {
  const mcp = new StatechartMcpServer()
  for (const name of ["validate_sc", "outline_sc", "simulate_sc", "test_sc"]) {
    const args = name === "test_sc" ? scenario : name === "simulate_sc" ? { steps: [] } : {}
    for (const candidate of [source, "machine Bad {"]) {
      const reply = await mcp.callTool(name, { source: candidate, ...args })
      expect(reply.structuredContent).toEqual(JSON.parse(reply.content[0]!.text))
      expect(reply.structuredContent).toMatchObject(
        candidate === source
          ? { ok: true, machineName: "Policy", diagnostics: [], errorCount: 0, warningCount: 0 }
          : { ok: false, error: { code: "invalid-source" }, diagnostics: expect.any(Array) },
      )
    }
    expect((await mcp.callTool(name, {})).structuredContent).toMatchObject({
      ok: false,
      error: { code: "invalid-arguments" },
      diagnostics: [],
    })
  }
  const changed = { ...scenario, steps: [{ event, expected: { ...expected, rules: [] } }] }
  const result = await mcp.callTool("test_sc", { source, ...changed })
  expect(result.structuredContent).toEqual(await testStatechartSource(source, changed))
  expect(result.structuredContent).toMatchObject({ error: { code: "assertion-failed", step: 1 } })
  const transport = await mcp.handleMessage({ id: 1, method: "missing" })
  assert(transport?.error)
  expect(transport.error.code).toBe(-32601)
})

test("rules are compared at startup and per step, respecting repetition and short-circuiting", async () => {
  const policy = `machine Counter {
    events { GO }
    ruleset start -> string { _ => "open" }
    ruleset yes -> boolean { _ => true }
    ruleset skip -> boolean { _ => false }
    initial Check
    choice Check { match start { "open" => Running _ => Done } }
    state Running { on GO [(ruleset yes or ruleset skip) and ruleset yes] -> Done }
    final Done
  }`
  const first = { state: "Running", calls: [], rules: [{ ruleset: "start", value: "open" }] }
  const yes = { ruleset: "yes", value: true }
  const last = { state: "Done", calls: [], rules: [yes, yes] }
  const event = { type: "GO" }
  const traced = await simulateStatechartSource(policy, { steps: [{ event }], traceRules: true })
  expect(traced.ok, JSON.stringify(traced)).toBe(true)
  expect(traced.trace).toEqual([first, last])
  const run = (initial: typeof first, expected: typeof last) =>
    testStatechartSource(policy, { initial, steps: [{ event, expected }] })
  expect((await run(first, last)).ok).toBe(true)
  expect(await run({ ...first, rules: [] }, last)).toMatchObject({
    ok: false,
    divergence: { step: 0, actual: first },
    trace: [first],
  })
  expect(await run(first, { ...last, rules: [yes] })).toMatchObject({
    ok: false,
    divergence: { step: 1, actual: last },
  })
})

test("a malformed assertion is an argument error, separate from source diagnostics and divergence", async () => {
  const mcp = new StatechartMcpServer()
  for (const name of ["validate_sc", "outline_sc", "simulate_sc", "test_sc"]) {
    const reply = await mcp.callTool(name, {})
    expect(reply.structuredContent).toEqual(JSON.parse(reply.content[0]!.text))
    expect(reply.structuredContent).toMatchObject({
      ok: false,
      machineName: null,
      diagnostics: [],
      errorCount: 0,
      warningCount: 0,
      error: { code: "invalid-arguments" },
    })
    const invalid = await mcp.callTool(name, {
      source: "machine Broken {",
      ...(name === "test_sc"
        ? { initial, steps: [] }
        : name === "simulate_sc"
          ? { steps: [] }
          : {}),
    })
    expect(invalid.structuredContent).toMatchObject({
      ok: false,
      machineName: "Broken",
      error: { code: "invalid-source" },
    })
  }
  for (const rules of [[{ ruleset: "enabled" }], [{ ruleset: "", value: 0 }], false]) {
    const reply = await mcp.callTool("test_sc", {
      source,
      initial,
      steps: [{ event, expected: { ...expected, rules } }],
    })
    expect(reply.structuredContent).toMatchObject({
      ok: false,
      error: { code: "invalid-arguments", step: 1 },
      trace: [],
    })
  }
})

test.each([
  { type: "number | undefined", expression: "event.n", path: "", value: null, native: undefined },
  {
    type: "Option<number | undefined>",
    expression: "Option.Some(event.n)",
    path: "/value",
    value: { _adt: "Option", _tag: "Some", value: null },
    native: { _adt: "Option", _tag: "Some", value: undefined },
  },
  {
    type: "(number | undefined)[]",
    expression: "event.n",
    path: "/0",
    value: [null],
    native: [undefined],
  },
])(
  "$type decisions survive JSON round trips and differ from null",
  async ({ type, expression, path, value, native }) => {
    const strategy = type.endsWith("[]") ? "strategy collect" : ""
    const source = `machine Optional {
    events { A(n: number) B }
    ruleset maybe(event: A | B) ${strategy} -> ${type} { _ => ${expression} }
    initial Ready
    state Ready { on B -> match maybe(event) { _ => Done } }
    final Done
  }`
    const event = { type: "B" }
    const request = { source, steps: [{ event }], traceRules: true }
    const simulated = await simulateStatechartSource(request)
    const mcp = new StatechartMcpServer()
    const result = await mcp.callTool("simulate_sc", request)
    const parsed = JSON.parse(result.content[0]!.text)
    expect(parsed).toStrictEqual(simulated)
    const [initial, expected] = parsed.trace
    const rule = { ruleset: "maybe", value, undefinedPaths: [path] }
    expect(expected.rules).toStrictEqual([rule])
    const assertion = { source, initial, steps: [{ event, expected }] }
    expect((await testStatechartSource(assertion)).ok).toBe(true)
    expect((await mcp.callTool("test_sc", assertion)).structuredContent).toMatchObject({ ok: true })
    const testRule = (decision: unknown) =>
      mcp
        .callTool("test_sc", {
          source,
          initial,
          steps: [{ event, expected: { ...expected, rules: [decision] } }],
        })
        .then((r) => r.structuredContent)
    expect(await testRule({ ruleset: "maybe", value: native })).toMatchObject({
      ok: true,
      replay: assertion,
    })
    expect(await testRule({ ruleset: "maybe", value })).toMatchObject({
      error: { code: "assertion-failed", step: 1 },
    })
    for (const undefinedPaths of [1, [], [path, path], ["/absent"]])
      expect(await testRule({ ...rule, undefinedPaths })).toMatchObject({
        error: { code: "invalid-arguments", step: 1 },
      })
  },
)

test("replay only accepts own event tags and captures a getter once", async () => {
  for (const bad of [
    Object.assign(Object.create({ type: "CHECK" }), { amount: 10 }),
    {
      get type(): string {
        throw new Error("unreadable")
      },
    },
  ]) {
    const report = await simulateStatechartSource(source, { steps: [{ event: bad }] })
    expect(report).toMatchObject({ ok: false, error: { code: "invalid-event", step: 1 } })
  }
  let reads = 0
  const tagged = {
    amount: 10,
    get type() {
      if (++reads > 1) throw new Error("second tag read")
      return "CHECK"
    },
  }
  const result = await testStatechartSource(source, {
    initial,
    steps: [{ event: tagged, expected }],
  })
  expect(result.ok, JSON.stringify(result.error)).toBe(true)
  expect(reads).toBe(1)
  assert(result.replay)
  expect((await testStatechartSource(result.replay)).ok).toBe(true)
  expect(reads).toBe(1)
})
