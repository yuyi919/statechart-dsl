import * as fs from "node:fs"
import * as path from "node:path"
import {
  compileStatechartSourceToMermaid,
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../runtime/agent-tools.js"
import { sourceDiagnostics } from "../runtime/diagnostics.js"
import { isRecord, parseEvalInput } from "../runtime/eval-input.js"
import { version } from "../version.js"
import { runSimulation, simulationSchema } from "../runtime/machine/replay/index.js"

function simulationTool(check: boolean) {
  return {
    name: check ? "test_sc" : "simulate_sc",
    description: check
      ? "Check a deterministic StateClause trace. Supply initial and each step's expected {state, calls} and optionally rules from simulate_sc. Stops at the first difference (startup is step 0). No host code or I/O."
      : "Replay StateClause public events or virtual time offline. Returns startup and per-step {state, calls} plus replay input. Actions are recorded by name. Supply data-only guard, delay or pending actor doubles.",
    inputSchema: simulationSchema(check),
  }
}

export interface JsonRpcRequest {
  readonly jsonrpc?: string
  readonly id?: string | number | null
  readonly method: string
  readonly params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  readonly jsonrpc: "2.0"
  readonly id: string | number | null
  readonly result?: unknown
  readonly error?: {
    readonly code: number
    readonly message: string
  }
}

export interface McpToolDefinition {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
}

interface McpToolCallResult {
  readonly content: readonly { readonly type: "text"; readonly text: string }[]
  readonly structuredContent?: Record<string, unknown>
  readonly isError?: boolean
}

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2024-11-05", "2025-03-26"])

export const STATECHART_MCP_TOOLS: readonly McpToolDefinition[] = Object.freeze([
  {
    name: "validate_sc",
    description:
      "Statically validate self-contained StateClause (.sc) source. Returns 1-based diagnostics and the first machineName, or null for declarations alone, comments or empty input.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "Complete StateClause (.sc) source code to validate.",
        },
      },
      required: ["source"],
      additionalProperties: false,
    },
  },
  {
    name: "outline_sc",
    description:
      "Inspect the structure of a StateClause (.sc) document: types, services, context fields, events, actions, guards, actors, named delays, event payloads, binding contracts, topologically sorted facts, ruleset strategies, states and data-only projection diagnostics. Structure only. Never executes effects.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "StateClause (.sc) source code to outline.",
        },
      },
      required: ["source"],
      additionalProperties: false,
    },
  },
  {
    name: "eval_sc_ruleset",
    description:
      "Deterministically evaluate derived facts and one or all rulesets of a StateClause (.sc) document using the zero-eval runtime, returning values, matched arm traces and skipped domains. A single rule requires its declared public event.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "StateClause (.sc) source code to evaluate.",
        },
        input: {
          type: "object",
          description:
            "Runtime input with context, optional event and either arg (single rule) or args (batch).",
          additionalProperties: false,
          properties: {
            context: { type: "object" },
            event: { type: "object" },
            arg: { description: "Business value for the requested ruleset." },
            args: { type: "object", description: "Business values keyed by ruleset name." },
          },
        },
        ruleset: {
          type: "string",
          minLength: 1,
          description: "Optional name of a single ruleset to evaluate (defaults to all rulesets).",
        },
        maxSteps: {
          type: "integer",
          minimum: 1,
          description: "Optional evaluation step budget guard.",
        },
      },
      required: ["source"],
      additionalProperties: false,
    },
  },
  {
    name: "compile_mermaid",
    description:
      "Validate a StateClause (.sc) document and compile its machine(s) to Mermaid stateDiagram-v2 markup.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "StateClause (.sc) source code to compile into Mermaid.",
        },
      },
      required: ["source"],
      additionalProperties: false,
    },
  },
  {
    name: "get_sc_syntax_guide",
    description:
      "Return the authoritative StateClause (.sc) syntax guide or concise LLM system prompt so agents can write valid .sc code without guessing.",
    inputSchema: {
      type: "object",
      properties: {
        format: {
          type: "string",
          enum: ["system-prompt", "full-manual"],
          description:
            "Guide format: 'system-prompt' (concise LLM prompt, default) or 'full-manual' (complete docs/DSL-SYNTAX.md manual).",
        },
      },
      additionalProperties: false,
    },
  },
  simulationTool(false),
  simulationTool(true),
])

function readSyntaxGuide(format: "system-prompt" | "full-manual"): McpToolCallResult {
  const base = path.resolve(import.meta.dirname, "..")
  // Source tests read the canonical manual. A built server must use its own packaged copy.
  const file =
    format === "system-prompt"
      ? path.resolve(base, "../prompts/statechart-system-prompt.md")
      : path.resolve(
          base,
          path.basename(base) === "src" ? "../../../docs/DSL-SYNTAX.md" : "DSL-SYNTAX.md",
        )
  try {
    return textResult(fs.readFileSync(file, "utf8"))
  } catch {
    return textResult(`Unable to read syntax guide: ${format}.`, true)
  }
}

function textResult(text: string, isError = false): McpToolCallResult {
  return isError
    ? { content: [{ type: "text", text }], isError: true }
    : { content: [{ type: "text", text }] }
}

// Keep the original text for existing clients and expose the same failure
// as a stable code for clients that consume structured tool results.
function invalidArguments(message: string): McpToolCallResult {
  return {
    ...textResult(`Invalid arguments: ${message}`, true),
    structuredContent: { ok: false, error: { code: "invalid-arguments", message } },
  }
}

// Source tools expose the same JSON object to MCP and in-process callers.
// JSON-RPC protocol errors remain on the response itself.
function sourceResult<T extends { readonly ok: boolean }>(
  report: T,
  isError = !report.ok,
): McpToolCallResult {
  return { ...textResult(JSON.stringify(report), isError), structuredContent: { ...report } }
}

export class StatechartMcpServer {
  readonly name = "statechart-mcp"
  readonly version = version

  async handleMessage(request: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const isNotification = request.id === undefined
    if (typeof request.method !== "string") {
      if (isNotification) return null
      return {
        jsonrpc: "2.0",
        id: request.id ?? null,
        error: { code: -32600, message: "Invalid Request: missing method." },
      }
    }

    if (
      request.method === "notifications/initialized" ||
      request.method.startsWith("notifications/")
    ) {
      return null
    }

    const id = request.id ?? null

    if (request.method === "initialize") {
      const requestedVersion =
        typeof request.params?.protocolVersion === "string"
          ? request.params.protocolVersion
          : "2025-03-26"
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
        ? requestedVersion
        : "2025-03-26"
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: this.name, version: this.version },
        },
      }
    }

    if (request.method === "ping") {
      return { jsonrpc: "2.0", id, result: {} }
    }

    if (request.method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: STATECHART_MCP_TOOLS },
      }
    }

    if (request.method === "tools/call") {
      const params = request.params
      const toolName = typeof params?.name === "string" ? params.name : ""
      const args = isRecord(params?.arguments) ? params.arguments : {}
      const callResult = await this.callTool(toolName, args)
      return { jsonrpc: "2.0", id, result: callResult }
    }

    if (isNotification) return null
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${request.method}` },
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallResult> {
    switch (name) {
      case "simulate_sc":
      case "test_sc":
        return sourceResult(await runSimulation(args, name === "test_sc"))
      case "validate_sc":
      case "outline_sc": {
        const extra = Object.keys(args).find((key) => key !== "source")
        if (typeof args.source !== "string" || extra !== undefined) {
          const message =
            extra === undefined ? "'source' (string) is required." : `Unexpected field '${extra}'.`
          return sourceResult({
            ...sourceDiagnostics(null, []),
            ok: false,
            error: { code: "invalid-arguments", message },
          })
        }
        const report =
          name === "validate_sc"
            ? await validateStatechartSource(args.source)
            : await outlineStatechartSource(args.source)
        // Retain the validation tools' existing isError behavior for valid requests.
        return sourceResult(report, false)
      }

      case "eval_sc_ruleset": {
        if (typeof args.source !== "string") {
          return invalidArguments("'source' (string) is required.")
        }
        if (args.ruleset !== undefined && typeof args.ruleset !== "string") {
          return invalidArguments("'ruleset' must be a string when provided.")
        }
        const extra = Object.keys(args).find(
          (key) => !["source", "input", "ruleset", "maxSteps"].includes(key),
        )
        if (extra !== undefined)
          return invalidArguments(`unexpected '${extra}'. Put rule input under 'input'.`)
        const parsedInput = parseEvalInput(args.input === undefined ? {} : args.input, args.ruleset)
        if (!parsedInput.ok) return invalidArguments(parsedInput.error)
        if (
          args.maxSteps !== undefined &&
          (typeof args.maxSteps !== "number" ||
            !Number.isInteger(args.maxSteps) ||
            args.maxSteps < 1)
        ) {
          return invalidArguments("'maxSteps' must be a positive integer.")
        }
        const options: { ruleset?: string; maxSteps?: number } = {}
        if (args.ruleset !== undefined) options.ruleset = args.ruleset
        if (args.maxSteps !== undefined) options.maxSteps = args.maxSteps
        const report = await evalStatechartSource(
          args.source,
          parsedInput.input,
          Object.keys(options).length > 0 ? options : undefined,
        )
        return textResult(JSON.stringify(report, null, 2))
      }

      case "compile_mermaid": {
        if (typeof args.source !== "string") {
          return textResult("Invalid arguments: 'source' (string) is required.", true)
        }
        const report = await compileStatechartSourceToMermaid(args.source)
        return textResult(JSON.stringify(report, null, 2))
      }

      case "get_sc_syntax_guide": {
        const format = args.format === "full-manual" ? "full-manual" : "system-prompt"
        if (
          args.format !== undefined &&
          args.format !== "system-prompt" &&
          args.format !== "full-manual"
        ) {
          return textResult(
            "Invalid arguments: 'format' must be 'system-prompt' or 'full-manual'.",
            true,
          )
        }
        return readSyntaxGuide(format)
      }

      default:
        return textResult(`Unknown tool: '${name}'.`, true)
    }
  }
}
