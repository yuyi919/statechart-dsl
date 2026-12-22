import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { outlineStatechartSource } from "../src/browser.js"
import {
  compileMachineToXState,
  compileModuleIR,
  createStatechartServices,
  type Model,
} from "../src/index.js"

function parse(source: string) {
  return parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(source, {
    validation: true,
  })
}

const errors = "error PaymentDeclined(reason: string) error Timeout"
const result = "Result<string, PaymentDeclined | Timeout>"

test.each(["", "strategy first"])("failure %s lowers to the explicit Result", async (strategy) => {
  async function lower(type: string) {
    const source = `${errors} machine M {
      events { GO(reply: ${result}) }
      ruleset pay ${strategy} -> ${type} {
        | event.reply is Result.Err(PaymentDeclined(reason)) => Result.Ok(reason)
        | event.reply is Result.Err(Timeout()) => Result.Err(Timeout())
        _ => event.reply
      }
    }`
    const doc = await parse(source)
    expect(doc.diagnostics).toEqual([])
    const outline = await outlineStatechartSource(source)
    expect(outline.machines[0]?.rulesets[0]).toMatchObject({ returnType: result })
    return JSON.stringify(compileModuleIR(doc.parseResult.value), (key, value) =>
      key === "source" ? undefined : value,
    )
  }
  expect(await lower("string failure PaymentDeclined | Timeout")).toEqual(await lower(result))
})

async function diagnostics(source: string) {
  const doc = await parse(source)
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  return doc.diagnostics?.filter((d) => d.severity === 1).map((d) => d.message)
}

test.each(["sum", "max", "collect"])("rejects failure on %s", async (strategy) => {
  expect(
    await diagnostics(
      `machine M { ruleset pay strategy ${strategy} -> number failure string { _ => Result.Ok(1) } }`,
    ),
  ).toContainEqual(expect.stringMatching(/failure.*first/))
})

test.each([
  ["string", '"paid"'],
  ["string", "Result.Err(1)"],
  ["string", 'Result.Ok(Result.Ok("paid"))'],
  ["Result<string, number>", 'Result.Ok("paid")'],
  ["Result<string, number>", "Result.Err(1)"],
])("requires each layer of %s failure string for %s", async (type, value) => {
  const messages = await diagnostics(
    `machine M { ruleset pay -> ${type} failure string { _ => ${value} } }`,
  )
  expect(messages).toContainEqual(
    expect.stringContaining(
      `not assignable to ruleset 'pay' result type 'Result<${type}, string>'`,
    ),
  )
})

test("preserves an explicitly nested Result", async () => {
  expect(
    await diagnostics(`machine M {
    ruleset pay -> Result<string, number> failure string { _ => Result.Ok(Result.Err(1)) }
  }`),
  ).toEqual([])
})

test.each(["type Result = string machine M {", "machine M { type Result = string"])(
  "respects a user-defined Result in %s",
  async (prefix) => {
    expect(
      await diagnostics(`${prefix} ruleset pay -> string failure string { _ => "paid" } }`),
    ).toContainEqual(expect.stringMatching(/Result.*conflicts with the built-in/))
  },
)

test("implicit Result alone is recorded as a builtin and requires v6", async () => {
  const doc = await parse(
    "machine M { events { GO(reply: any) } ruleset pay -> string failure string { _ => event.reply } }",
  )
  expect(doc.diagnostics).toEqual([])
  const model = doc.parseResult.value
  expect(compileModuleIR(model).builtins).toEqual(["Result"])
  expect(() => compileMachineToXState(model.machines[0]!, undefined, "v5")).toThrow(
    /Result.*--target v6/,
  )
})

test.each(["choice Route { match pay", "state Route { on GO -> match pay"])(
  "checks payload bindings and exhaustive error branches for %s",
  async (selector) => {
    const source = `${errors} machine M {
      events { GO }
      ruleset pay -> string failure PaymentDeclined | Timeout { _ => Result.Ok("paid") }
      initial Route
      ${selector} {
        | Result.Ok(id) => Done
        | Result.Err(PaymentDeclined(reason)) => Failed(reason)
      } }
      state Failed(code: number) {}
      final Done
    }`
    expect(await diagnostics(source)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Non-exhaustive.*Result.Err/),
        expect.stringContaining("Value 'reason' is not assignable"),
      ]),
    )
  },
)

test("choice still requires a fallback for failure rules", async () => {
  expect(
    await diagnostics(`machine M {
    ruleset pay -> string failure string { true => Result.Ok("paid") }
    initial Route
    choice Route { match pay { _ => Done } }
    final Done
  }`),
  ).toContainEqual(expect.stringMatching(/pay.*fallback/))
})

test.each(["", " -> string failure", " -> string failure { reason:"])(
  "outline reports diagnostics for incomplete signature %s",
  async (signature) => {
    const report = await outlineStatechartSource("machine M { ruleset pay" + signature)
    expect(report.ok).toBe(false)
  },
)
