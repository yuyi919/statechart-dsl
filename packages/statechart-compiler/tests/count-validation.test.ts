import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test, vi } from "vite-plus/test"
import { evalStatechartSource, validateStatechartSource } from "../src/browser.js"
import { createStatechartServices, type Model } from "../src/index.js"
import { isRuleStrategy } from "../src/language/generated/ast.js"

function model(arms: string, type = "number", strategy = "strategy count") {
  return `machine Tally {
    context { a: boolean = false b: boolean = true n: number = 0 }
    events { GO }
    facts { active = ctx.a or ctx.b }
    ruleset count ${strategy} -> ${type} { ${arms} }
  }`
}

test("only count has condition-only arms and accepts the existing condition grammar", async () => {
  expect(isRuleStrategy("count")).toBe(true)
  for (const text of [
    "ctx.a | ctx.b",
    "| ctx.a | ctx.b",
    "ctx.a /* next */ | ctx.b",
    "ctx.a\n| ctx.b",
    "ctx.a or ctx.b | (ctx.a and !ctx.b)",
    "facts.active | ctx.n is number where ctx.n > 0",
  ]) {
    const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
    const doc = await parse(model(text), { validation: true })
    expect(doc.diagnostics, text).toEqual([])
    const rule = doc.parseResult.value.machines[0]!.rulesets[0]!
    expect(rule.strategy).toBe("count")
    expect(rule.arms).toHaveLength(2)
    for (const arm of rule.arms) {
      expect(arm.condition).toBeDefined()
      expect(arm.result).toBeUndefined()
      expect(arm.wildcard).toBe(false)
    }
  }
})

test.each([
  "",
  "ctx.a => 1",
  "ctx.a => 0",
  "_",
  "_ => 0",
  "| ctx.a | _",
  "| ctx.b |",
  "ctx.a or",
  "ctx.a ctx.b",
  "| ctx.a\nctx.b",
  "ctx.a /* gap */ ctx.b",
  "true (false)",
])("count does not admit a result, fallback, or incomplete arm in %s", async (arms) => {
  const result = await validateStatechartSource(model(arms))
  expect(result.ok).toBe(false)
  expect(result.diagnostics.some((d) => d.severity === "error")).toBe(true)
  expect(result.diagnostics.map((d) => d.message).join()).not.toMatch(
    /exception|TypeError|failed to validate/i,
  )
})

test("constructor patterns in count never write parser ambiguities to CLI stdout", async ({
  onTestFinished,
}) => {
  const output = vi.spyOn(console, "log").mockImplementation(() => {})
  onTestFinished(() => output.mockRestore())
  const result = await validateStatechartSource(`machine M {
    context { flag: Option<boolean> = Option.None }
    ruleset count strategy count -> number {
      ctx.flag is Option.Some(true)
      | ctx.flag is Option.Some(_)
    }
  }`)
  expect(result.diagnostics).toEqual([])
  expect(output).not.toHaveBeenCalled()
})

test("a pipe separates grouped conditions from calls even when an ADT shares a path", async () => {
  const input = { context: { a: false, b: false, n: 0 }, event: { type: "GO" } }
  const source = (body: string) => "data ctx { a(x: boolean) } " + model(body)
  for (const [body, expected] of [
    ["ctx.a (ctx.b)", 1],
    ["ctx.a | (ctx.b)", 0],
    ["| ctx.a /* gap */\n| (ctx.b)", 0],
  ] as const) {
    const result = await evalStatechartSource(source(body), input)
    expect(result.diagnostics).toEqual([])
    expect(result.results.count?.value).toBe(expected)
    expect(result.results.count?.matchedArms).toHaveLength(expected)
  }
})

test.each(["", "strategy first", "strategy sum", "strategy collect", "strategy max"])(
  "a valued rule still needs a result with %s",
  async (strategy) => {
    expect((await validateStatechartSource(model("ctx.a | ctx.b", "number", strategy))).ok).toBe(
      false,
    )
  },
)

test.each(["string", "number[]", "number | null", "any", "unknown"])(
  "count rejects return type %s at the declared type",
  async (type) => {
    const src = model("ctx.a", type)
    const { diagnostics } = await validateStatechartSource(src)
    const errors = diagnostics.filter((d) => d.severity === "error")
    expect(errors).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/strategy 'count'.*'number'/) }),
    ])
    const error = errors[0]!
    expect(src.split("\n")[error.line - 1]!.slice(error.column - 1, error.endColumn - 1)).toBe(type)
  },
)

test.each([
  ["ctx.a", "number fails unknown", /fails.*first/],
  ["facts.missing", "number", /Unknown fact/],
  ["ctx.missing", "number", /Unknown field/],
  ["event.absent", "number", /Unknown event field/],
] as const)("count still validates %s and %s", async (arm, type, message) => {
  const { diagnostics } = await validateStatechartSource(model(arm, type))
  expect(diagnostics.filter((d) => d.severity === "error").map((d) => d.message)).toContainEqual(
    expect.stringMatching(message),
  )
})
