import { assert, expect, test } from "vite-plus/test"
import {
  createLiveMachineStore,
  loadLiveMachine,
  outlineStatechartSource,
  validateStatechartSource,
  type HostContract,
} from "../../src/browser.js"

const source = `type Name = string
machine Policy {
  input { names: (string | number)[] }
  events { SET(item: { label: "a;b|c" | "x y", code?: number }, owner: Name) }
  ruleset echo(value: string | number) -> string | number { _ => value }
  initial Ready
  state Ready { on SET -> Ready }
}`
const equivalent = {
  input: { names: " Array < number | (string | number) > " },
  events: { SET: { owner: "(Name)", item: `{code?: (number); label: 'x y' | "a;b|c"}` } },
  rulesets: { echo: { parameterType: "number|string", returnType: "(number | string)" } },
} satisfies HostContract

test("host signature equality covers nested unions, arrays, records, parameters and results", async () => {
  const original = await outlineStatechartSource(source)
  assert(original.ok, JSON.stringify(original.diagnostics))
  const report = await outlineStatechartSource(source, { contract: equivalent })
  expect(report).toEqual(original)
  expect((await loadLiveMachine(source, { contract: equivalent })).ok).toBe(true)
})

test("structural matching retains literals, optionality, array depth, names and full syntax", async () => {
  const input = (names: string) => ({ input: { names } })
  const event = (item: string, owner = "Name") => ({ events: { SET: { item, owner } } })
  const result = (returnType: string, parameterType = "string|number") => ({
    rulesets: { echo: { returnType, parameterType } },
  })
  for (const [contract, code] of [
    [input("string | number[]"), "host-input"],
    [input("(number|string)[][]"), "host-input"],
    [input("ReadonlyArray<string|number>"), "host-input"],
    [input("(string | number)[] junk"), "host-input"],
    [input("Array<number | string> @"), "host-input"],
    [event(equivalent.events.SET.item, "string"), "host-event"],
    [event(equivalent.events.SET.item.replace("code?", "code")), "host-event"],
    [event(equivalent.events.SET.item.replace("x y", "xy")), "host-event"],
    [event(equivalent.events.SET.item.replace("a;b", "a,b")), "host-event"],
    [result("number"), "host-ruleset"],
    [result("string | number", "string"), "host-ruleset"],
    [result("string|number|"), "host-ruleset"],
  ] as const) {
    const report = await validateStatechartSource(source, { contract })
    expect(report.ok, JSON.stringify(contract)).toBe(false)
    expect(report.diagnostics).toContainEqual(expect.objectContaining({ code }))
  }
})

test("ordered generic arguments stay distinct and malformed host signatures fail closed", async () => {
  const policy = source.replace(
    "names: (string | number)[]",
    "names: Result<string | number, boolean>",
  )
  for (const [names, ok] of [
    ["Result<(number|string),boolean>", true],
    ["Result<boolean,number|string>", false],
    ["Result<string|number;boolean>", false],
    ["Result<string|number>", false],
    ["Result<(number|string),boolean", false],
  ] as const) {
    const report = await validateStatechartSource(policy, { contract: { input: { names } } })
    expect(report.ok, JSON.stringify(report.diagnostics)).toBe(ok)
  }
})

test("host signatures round-trip outline literals outside the decimal notation of .sc", async () => {
  const model = `machine M {
    input { n: 0.0000001 | 1000000000000000000000 }
    initial A final A
  }`
  const outline = await outlineStatechartSource(model)
  assert(outline.ok, JSON.stringify(outline.diagnostics))
  const literal = outline.machines[0]!.contracts!.input[0]!.type
  expect(literal).toBe("1e-7 | 1e+21")
  for (const n of [literal, "1e+21 | 1e-7"]) {
    const result = await validateStatechartSource(model, { contract: { input: { n } } })
    expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
  }
})

test("quoted outline control characters and literal backslashes stay distinct", async () => {
  const model = `machine Quoted { input { mark: "\\0" | "\\\\u0000" } initial A final A }`
  const report = await outlineStatechartSource(model)
  assert(report.ok, JSON.stringify(report.diagnostics))
  const mark = report.machines[0]!.contracts!.input[0]!.type
  expect(mark).toBe(String.raw`"\u0000" | "\\u0000"`)
  expect((await validateStatechartSource(model, { contract: { input: { mark } } })).ok).toBe(true)
  expect(
    (
      await validateStatechartSource(model, {
        contract: { input: { mark: String.raw`"\\u0000"` } },
      })
    ).ok,
  ).toBe(false)
})

test("host signatures decode four-digit Unicode escapes in either quote style exactly once", async () => {
  const model = String.raw`machine Quoted {
    input { mark: "\n" | "\\u000A" | "中" | "'" | '"' | "\\" }
    initial A final A
  }`
  for (const mark of [
    String.raw`"\u000A" | "\\u000A" | "\u4e2D" | "\u0027" | "\u0022" | "\u005C"`,
    String.raw`'\u000a' | '\\u000A' | '\u4E2D' | '\u0027' | '\u0022' | '\u005c'`,
  ]) {
    const loaded = await loadLiveMachine(model, { contract: { input: { mark } } })
    expect(loaded.ok, JSON.stringify(loaded.diagnostics)).toBe(true)
  }
})

test("signature parse failures identify each contract path separately from valid type drift", async () => {
  const contract = {
    input: { names: "Array<string" },
    events: { SET: { item: "number @", owner: "Name |" } },
    rulesets: { echo: { parameterType: "Array<string", returnType: "string |" } },
  }
  const result = await validateStatechartSource(source, { contract })
  const failures = result.diagnostics.filter(({ code }) => code === "host-signature")
  expect(failures).toHaveLength(5)
  for (const path of [
    "input.names",
    "events.SET.item",
    "events.SET.owner",
    "rulesets.echo.parameterType",
    "rulesets.echo.returnType",
  ]) {
    expect(failures).toContainEqual(
      expect.objectContaining({
        severity: "error",
        message: expect.stringContaining(path),
      }),
    )
  }
  const mismatch = await validateStatechartSource(source, {
    contract: { input: { names: "number" } },
  })
  expect(mismatch.diagnostics.map((d) => d.code)).toEqual(["host-input"])
})

test("a malformed Unicode escape cannot silently match a literal without its backslash", async () => {
  const model = `machine M { input { mark: "u12ZZ" } initial A final A }`
  const invalid = await loadLiveMachine(model, {
    contract: { input: { mark: String.raw`'\u12ZZ'` } },
  })
  assert(!invalid.ok)
  expect(invalid.errors[0]).toMatchObject({
    code: "host-signature",
    message: expect.stringContaining("input.mark"),
  })
  expect(invalid.errors.map((d) => d.code)).toContain("host-input")
})

function actorSource(result: string, input = "Result<string, number>") {
  return `type Label = string
    type Other = string
    machine M { actors { read(arg: ${input}): ${result} } initial A final A }`
}

test.each([
  ["string", "string | string", "number"],
  ["Promise<string>", "Promise<string | string>", "Promise<number>"],
  ["Promise<string>", "(Promise<(string)>) | Promise<string>", "Promise<string | number>"],
  ["string[]", "Array<string> | (string[])", "string[][]"],
  ["Label", "(Label | Label) | Label", "Other"],
  ["string | number", "number | (string | string)", "number"],
] as const)(
  "outline contracts admit %s and %s in both directions before rejecting %s",
  async (a, b, changed) => {
    for (const [before, after] of [
      [a, b],
      [b, a],
    ] as const) {
      const original = actorSource(before)
      const outline = await outlineStatechartSource(original)
      const slot = outline.machines[0]?.contracts?.slots[0]
      assert(slot?.kind === "actor", JSON.stringify(outline.diagnostics))
      expect(slot.returnType).toBe(before)
      const options = {
        contract: { actors: { read: slot } },
        actors: { read: async () => "value" },
      }
      const store = createLiveMachineStore(options)
      assert((await store.apply(original)).ok)
      const check = (source: string) =>
        Promise.all([
          validateStatechartSource(source, options),
          outlineStatechartSource(source, options),
          loadLiveMachine(source, options),
          store.apply(source),
        ] as const)
      const reports = await check(actorSource(after))
      for (const report of reports) expect(report.ok, JSON.stringify(report.diagnostics)).toBe(true)
      const second = store.getCurrent()
      expect(second?.version).toBe(2)
      for (const [bad, path] of [
        [actorSource(changed), "returnType"],
        [actorSource(after, "Result<number, string>"), "input[0].type"],
      ] as const) {
        for (const report of await check(bad)) {
          expect(report.ok).toBe(false)
          expect(report.diagnostics).toContainEqual(
            expect.objectContaining({
              code: "host-slot",
              message: expect.stringContaining(`actors.read.${path}`),
            }),
          )
        }
        expect(store.getCurrent()).toBe(second)
        expect(store.snapshot()).toMatchObject({ version: 2, historyDepth: 1 })
      }
    }
  },
)

test("success-only contracts preserve aliases and distinct union members", async () => {
  const contract = { actors: { read: { success: "string" } } }
  for (const type of [
    "string | string",
    "Promise<(string | string)>",
    "PromiseLike<Promise<string | (string)>>",
  ]) {
    const report = await validateStatechartSource(actorSource(type), { contract })
    expect(report.ok, JSON.stringify(report.diagnostics)).toBe(true)
  }
  for (const type of [
    "Label | Label",
    "Promise<number>",
    "Promise<string | number>",
    "Promise<string>[]",
  ]) {
    const report = await validateStatechartSource(actorSource(type), { contract })
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "host-slot",
        message: expect.stringContaining("actors.read.success"),
      }),
    )
  }
})
