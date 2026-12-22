import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect, test } from "vite-plus/test"
import { StatechartMcpServer } from "../src/mcp/server.js"
import { validateStatechartSource } from "../src/browser.js"

async function guide(format: "system-prompt" | "full-manual", file: string) {
  const result = await new StatechartMcpServer().callTool("get_sc_syntax_guide", { format })
  const text = result.content[0]!.text
  expect(text).toBe(readFileSync(resolve(import.meta.dirname, "..", file), "utf8"))
  return Array.from(text.matchAll(/^\s*`{3}sc\n([\s\S]*?)^\s*`{3}/gm), (match) => match[1])
}
async function checkPaymentExample(source: string) {
  const example = readFileSync(
    resolve(import.meta.dirname, "../examples/payment-receipt.sc"),
    "utf8",
  )
  expect(source.trim()).toBe(example.trim())
  const result = await validateStatechartSource(source)
  expect(result.diagnostics).toEqual([])
}

async function valid(source: string) {
  const result = await validateStatechartSource(source)
  expect(result.errorCount, source + JSON.stringify(result.diagnostics)).toBe(0)
}

test("MCP system prompt sections compose into a working machine", async () => {
  const parts = await guide("system-prompt", "prompts/statechart-system-prompt.md")
  expect(parts).toHaveLength(7)
  const [types, sections, facts, sum, state, nested, payment] = parts
  await checkPaymentExample(payment!)
  await valid(`${types} machine Agent { ${sections} ${facts} ${sum}
 ruleset pickDecision -> Decision { | _ => Decision.Approve }
 initial idle ${state} final done final review final rejected }`)
  await valid(`machine Nested { initial parent ${nested} }`)
})

test("MCP manual complete program and contextual fragments validate", async () => {
  const parts = await guide("full-manual", "../../docs/dsl-syntax.md")
  expect(parts).toHaveLength(7)
  const [full, payment, facts, counts, arm, match, parallel] = parts
  await checkPaymentExample(payment!)
  await valid(full!)
  await valid(`machine Counts { events { A(n: number) B } ${counts} }`)
  await valid(`data Tone { Harsh(level:number) }
 machine Check { events { MSG(kind:string,intensity:number) } context { tone:Tone trust:number }
 ${facts} ruleset severity strategy max -> number { ${arm} } }`)
  await valid(
    `${full!.split("initial idle")[0]} initial idle state idle { ${match} } final warm final defensive }`,
  )
  await valid(`machine Call { events { UNMUTE MUTE CLOSE } initial Session ${parallel} }`)
})

test.each(["ruleset score -> number { | _ => 0 }", "initial parent state parent { final child }"])(
  "initial is optional where allowed: %s",
  async (body) => valid(`machine M { ${body} }`),
)

test.each([
  "final alone",
  "initial parent state parent { final a final b }",
  "initial p parallel p { region r { final a } }",
])("missing required initial: %s", async (body) => {
  const result = await validateStatechartSource(`machine M { ${body} }`)
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ severity: "error", message: expect.stringContaining("'initial'") }),
  )
})

test("semicolon after initial is invalid", async () => {
  expect(
    (
      await validateStatechartSource(
        "machine M { initial parent state parent { initial child; final child } }",
      )
    ).errorCount,
  ).toBeGreaterThan(0)
})
