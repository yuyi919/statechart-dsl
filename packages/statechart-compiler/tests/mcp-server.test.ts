import { describe, expect, test } from "vite-plus/test"
import { readJsonInput } from "../src/cli/cli-util.js"
import { StatechartMcpServer } from "../src/mcp/server.js"

const SAMPLE_SC = `
data Verdict {
  Pass
  Block(reason: string)
}

machine Gate {
  context {
    score: number = 80
  }
  events {
    CHECK
  }
  actions {
    logBlock(reason: string)
  }
  facts {
    isHigh = ctx.score >= 70
  }
  ruleset decide -> Verdict {
    | facts.isHigh => Verdict.Pass
    _ => Verdict.Block("low_score")
  }
  initial idle
  state idle {
    on CHECK -> match decide {
      | Verdict.Pass => done
      | Verdict.Block(reason) => blocked / logBlock(reason)
    }
  }
  final done
  final blocked
}
`

describe("StatechartMcpServer (JSON-RPC 2.0 MCP protocol)", () => {
  const server = new StatechartMcpServer()

  test.each([
    { ctx: { score: 90 } },
    { extra: true },
    { context: [] },
    { event: null },
    { args: [] },
    { arg: 0 },
    { arg: false, args: {} },
    "@file.json",
  ])("rejects the same malformed JSON input as CLI eval: %j", async (input) => {
    const cli = readJsonInput(JSON.stringify(input))
    expect.assert(!cli.ok)
    const mcp = await server.callTool("eval_sc_ruleset", { source: SAMPLE_SC, input })
    expect(mcp.isError).toBe(true)
    expect(mcp.structuredContent).toEqual({
      ok: false,
      error: { code: "invalid-arguments", message: cli.error },
    })
    expect(mcp.content[0]?.text).toBe(`Invalid arguments: ${cli.error}`)
  })

  test("allows business keys in the payload, never silently drops misplaced arguments", async () => {
    const request = { source: SAMPLE_SC, ruleset: "decide" }
    const valid = await server.callTool("eval_sc_ruleset", {
      ...request,
      input: { context: { ctx: true, score: 75 }, event: { type: "CHECK", extra: 1 } },
    })
    expect(JSON.parse(valid.content[0]!.text)).toMatchObject({
      ok: true,
      results: { decide: { value: { _tag: "Pass" } } },
    })
    for (const key of ["context", "arg", "args"]) {
      const invalid = await server.callTool("eval_sc_ruleset", { ...request, [key]: {} })
      expect(invalid.isError).toBe(true)
      expect(invalid.content[0]!.text).toContain(key)
    }
  })

  test.each([
    [{ input: { arg: false, args: {} } }, /both 'arg' and 'args'/],
    [{ ruleset: "decide", input: { arg: null, args: {} } }, /both 'arg' and 'args'/],
    [{ input: { arg: 0 } }, /batch.*'args'/i],
    [{ ruleset: "decide", input: { args: {} } }, /single.*'arg'/i],
    [{ ruleset: "", input: { arg: 0 } }, /ruleset.*non-empty/],
    [{ ruleset: "  " }, /ruleset.*non-empty/],
  ] as const)("rejects mixed or misplaced business arguments %j", async (request, message) => {
    const reply = await server.callTool("eval_sc_ruleset", { source: SAMPLE_SC, ...request })
    expect(reply.isError).toBe(true)
    expect(reply.content[0]!.text).toMatch(message)
  })

  test("forwards single and keyed batch arguments, including a falsy value", async () => {
    const source = "machine M { ruleset yes(value:boolean) { _ => value } }"
    for (const request of [
      { ruleset: "yes", input: { arg: false } },
      { input: { args: { yes: false } } },
    ]) {
      const reply = await server.callTool("eval_sc_ruleset", { source, ...request })
      expect(JSON.parse(reply.content[0]!.text)).toMatchObject({
        ok: true,
        results: { yes: { value: false } },
      })
    }
  })

  test("handles initialize, notifications/initialized, ping, and tools/list", async () => {
    const init = await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    })
    expect(init?.error).toBeUndefined()
    expect(init?.result).toMatchObject({
      protocolVersion: "2025-03-26",
      serverInfo: { name: "statechart-mcp" },
    })

    const notif = await server.handleMessage({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    })
    expect(notif).toBeNull()

    const ping = await server.handleMessage({ jsonrpc: "2.0", id: 2, method: "ping" })
    expect(ping?.result).toEqual({})

    const list = await server.handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" })
    expect.assert(list)
    const tools = (list.result as { tools: readonly { name: string }[] }).tools
    expect(tools.map((t) => t.name)).toEqual([
      "validate_sc",
      "outline_sc",
      "eval_sc_ruleset",
      "compile_mermaid",
      "get_sc_syntax_guide",
      "simulate_sc",
      "test_sc",
    ])
  })

  test("validates shared declarations while evaluation and Mermaid still require a machine", async () => {
    for (const source of ["", "// types", "type Id = string", "services { Mail }"]) {
      const result = await server.callTool("validate_sc", { source })
      expect(result.isError).toBeUndefined()
      expect(JSON.parse(result.content[0]!.text)).toEqual({
        ok: true,
        machineName: null,
        errorCount: 0,
        warningCount: 0,
        diagnostics: [],
      })
    }
    for (const tool of ["eval_sc_ruleset", "compile_mermaid"]) {
      const result = await server.callTool(tool, { source: "type Id = string" })
      expect(JSON.parse(result.content[0]!.text)).toMatchObject({ ok: false, machineName: null })
    }
  })

  test("keeps the original five tools and their argument errors compatible", async () => {
    const valRes = await server.callTool("validate_sc", { source: SAMPLE_SC })
    expect(valRes.isError).toBeUndefined()
    expect(JSON.parse(valRes.content[0]!.text)).toMatchObject({
      ok: true,
      machineName: "Gate",
      errorCount: 0,
    })

    const outRes = await server.callTool("outline_sc", { source: SAMPLE_SC })
    expect(JSON.parse(outRes.content[0]!.text)).toMatchObject({
      ok: true,
      machines: [
        {
          name: "Gate",
          initial: "idle",
          contracts: {
            events: [{ name: "CHECK", input: [] }],
            slots: [
              {
                kind: "action",
                name: "logBlock",
                input: [{ name: "reason", type: "string" }],
                success: "void",
                requirements: [],
              },
            ],
          },
          structure: {
            layer: "structure",
            effectsExecuted: false,
            dataOnly: false,
            definition: null,
            diagnostics: expect.arrayContaining([
              expect.objectContaining({
                code: "IMPLEMENTATION_REQUIRED",
                implementation: "actions.logBlock",
              }),
            ]),
          },
        },
      ],
    })

    const evalRes = await server.callTool("eval_sc_ruleset", {
      source: SAMPLE_SC,
      input: { context: { score: 40 }, event: { type: "CHECK" } },
      ruleset: "decide",
    })
    expect(JSON.parse(evalRes.content[0]!.text)).toMatchObject({
      ok: true,
      results: { decide: { value: { _tag: "Block", reason: "low_score" } } },
    })

    const mmdRes = await server.callTool("compile_mermaid", { source: SAMPLE_SC })
    const mmdJson = JSON.parse(mmdRes.content[0]!.text) as { ok: boolean; mermaid: string }
    expect(mmdJson.ok).toBe(true)
    expect(mmdJson.mermaid).toContain("stateDiagram-v2")

    const guidePrompt = await server.callTool("get_sc_syntax_guide", {})
    expect(guidePrompt.isError).toBeUndefined()
    expect(guidePrompt.content[0]!.text).toContain("StateClause")

    const guideManual = await server.callTool("get_sc_syntax_guide", { format: "full-manual" })
    expect(guideManual.isError).toBeUndefined()
    expect(guideManual.content[0]!.text).toContain("StateClause")

    const missingArg = await server.callTool("validate_sc", {})
    expect(missingArg.isError).toBe(true)

    const unknownTool = await server.callTool("no_such_tool", {})
    expect(unknownTool.isError).toBe(true)

    const unknownMethod = await server.handleMessage({
      jsonrpc: "2.0",
      id: 99,
      method: "unknown/method",
    })
    expect(unknownMethod?.error?.code).toBe(-32601)
  })
})
