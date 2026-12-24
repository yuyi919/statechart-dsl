import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assert, expect, test } from "vite-plus/test"
import {
  evalStatechartSource,
  loadLiveRules,
  type EvalSourceReport,
  type LiveEvalInput,
} from "../src/browser.js"
import {
  totals,
  overflowInput,
  overflowError,
  outputs,
  quote,
  quoteInput,
  division,
  divideInput,
} from "./numeric-source.js"

function evalCli(source: string, input: LiveEvalInput | string, status: 0 | 1) {
  const dir = mkdtempSync(join(tmpdir(), "numeric-live-"))
  try {
    const cli = join(import.meta.dirname, "../dist/cli/main.mjs")
    const file = join(dir, "numeric.sc")
    writeFileSync(file, source)
    const args = [
      "--disallow-code-generation-from-strings",
      cli,
      "eval",
      file,
      "--json",
      "--input",
      typeof input === "string" ? input : JSON.stringify(input),
    ]
    const result = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 10000 })
    expect(result.status, result.stderr || result.stdout).toBe(status)
    const { file: actual, ...report }: EvalSourceReport & { file: string } = JSON.parse(
      result.stdout,
    )
    expect(actual).toBe(file)
    return report
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test("where consumes its boolean tail and never prefixes CLI JSON with parser debugging", async () => {
  const source = `machine Discount {
    context { n: Option<number> = Option.None b: boolean = false d: number = 1 }
    ruleset r -> number { ctx.n is Option.Some(x) where x == 2 and ctx.b => x / ctx.d _ => 0 }
  }`
  for (const [b, d, exit] of [
    [true, 4, 0],
    [false, 0, 0],
    [true, 0, 1],
  ] as const) {
    const input = { context: { n: { _adt: "Option", _tag: "Some", value: 2 }, b, d }, event: {} }
    const report = evalCli(source, input, exit)
    expect(report).toStrictEqual(await evalStatechartSource(source, input))
    if (exit) expect(report.error).toContain("Division by zero at line 3")
    else expect(report.results.r?.value).toBe(b ? 0.5 : 0)
  }
})

test("an overflowing JSON input cannot become a successful null constructor payload", () => {
  const source = `machine M {
    context { n: number = 1 }
    ruleset r -> Option<number> { _ => Option.Some(ctx.n) }
  }`
  const report = evalCli(source, '{"context":{"n":1e309},"event":{}}', 1)
  expect(report).toMatchObject({ ok: false, facts: {}, results: {} })
  expect(report.error).toMatch(/Expected a finite number at line 3, offset \d+ \(r#0\)/)
})

test("CLI eval exits nonzero on sum overflow and never publishes null or earlier results", async () => {
  const report = evalCli(totals, overflowInput, 1)
  expect(report).toStrictEqual(await evalStatechartSource(totals, overflowInput))
  expect(report).toMatchObject({ ok: false, error: overflowError })
  expect(report.results).toEqual({})
  expect(report.facts).toEqual({})
})

test("the live interpreter stops at the first overflowing contribution", async () => {
  const loaded = await loadLiveRules(totals)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const context = {
    n: 1e308,
    get later() {
      throw new Error("read after overflow")
    },
  }
  expect(() => loaded.bundle.evaluateRuleset("total", { context, event: {} })).toThrow(
    new RangeError(overflowError),
  )
})

test("numeric outputs reject nonfinite values and aggregates never coerce inputs", async () => {
  const loaded = await loadLiveRules(outputs)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  for (const name of ["direct", "list", "total", "peak"]) {
    const evaluate = (n: unknown) =>
      loaded.bundle.evaluateRuleset(name, { context: { n }, event: {} })
    const wrongTypes = name === "total" || name === "peak" ? ["7", null, true, {}] : []
    for (const n of [NaN, Infinity, -Infinity, ...wrongTypes]) {
      expect(() => evaluate(n)).toThrow(/Expected a finite number at line /)
    }
    const zero = evaluate(-0)
    expect(zero.value).toStrictEqual(name === "list" ? [0] : 0)
    expect(zero.matchedArms[0]?.result).toBe(0)
  }
})

test("negative zero literals and directly returned numeric facts are normalized", async () => {
  const loaded = await loadLiveRules(
    outputs.replace("ruleset direct", "facts { copy = ctx.n } ruleset direct"),
  )
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const zero = loaded.bundle.evaluateRuleset("literal", { context: { n: -0 }, event: {} })
  expect(zero.value).toBe(0)
  expect(zero.facts.copy).toBe(0)
  expect(() => loaded.bundle.evaluateFacts({ context: { n: NaN }, event: {} })).toThrow(
    /Expected a finite number at line 3, offset \d+$/,
  )
})

test("CLI and live rules agree on grouped bindings, arithmetic, short circuits and trace order", async () => {
  const report = await evalStatechartSource(quote, quoteInput)
  expect(report).toMatchObject({
    ok: true,
    facts: { base: 3, total: -2.25, flag: true },
    results: {
      discount: {
        value: { _adt: "Option", _tag: "Some", value: 4.75 },
        matchedArms: [{ ruleId: "discount#0", bindings: { x: 7 } }],
      },
      checks: {
        value: [7, -0.5],
        matchedArms: [
          { ruleId: "checks#0", result: 7 },
          { ruleId: "checks#2", result: -0.5 },
        ],
      },
      short: { value: -2 },
    },
  })
  expect(evalCli(quote, quoteInput, 0)).toStrictEqual(report)
})

test("division by either sign of zero identifies the exact operation in every arm position", async () => {
  for (const [ruleset, line, operation] of [
    ["condition", 3, "event.n / event.d"],
    ["filtered", 5, "x / event.d"],
    ["nested", 8, "2 / event.d"],
  ] as const) {
    const report = await evalStatechartSource(division, divideInput, { ruleset })
    expect(report).toMatchObject({
      ok: false,
      error: `Division by zero at line ${line}, offset ${division.indexOf(operation)} (${ruleset}#0)`,
    })
    // JSON encodes the host's -0 as 0. Both signs must produce the same failure.
    if (ruleset === "condition") expect(evalCli(division, divideInput, 1)).toStrictEqual(report)
  }
})

test("failed fact arithmetic has its own source location and no rule ID", async () => {
  const source = `machine Derive {
    context { n: number = 0 }
    facts { scaled = 1 + (facts.base * 2) / 2 base = ctx.n }
    ruleset result -> number { _ => facts.scaled }
  }`
  const ordinary = await evalStatechartSource(source, { context: { n: 2 }, event: {} })
  expect(ordinary).toMatchObject({ ok: true, facts: { base: 2, scaled: 3 } })
  const report = await evalStatechartSource(source, { context: { n: 1e308 }, event: {} })
  expect(report).toMatchObject({
    ok: false,
    error: `Expected a finite number at line 3, offset ${source.indexOf("facts.base * 2")}`,
  })
})

test("invalid arithmetic operands abort in order, while grouped paths keep required-value checks", async () => {
  const source = `machine Values {
    context { n: number = 0 next: number = 0 }
    ruleset add -> number { _ => ctx.n + ctx.next }
    ruleset negate -> number { _ => -ctx.n }
    ruleset read -> number { _ => ((ctx.n)) }
  }`
  const loaded = await loadLiveRules(source)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const run = (name: string, n: unknown) =>
    loaded.bundle.evaluateRuleset(name, {
      context: {
        n,
        get next() {
          throw new Error("read after invalid operand")
        },
      },
      event: {},
    })
  const addError = new RangeError(
    `Expected a finite number at line 3, offset ${source.indexOf("ctx.n +")} (add#0)`,
  )
  const negateError = new RangeError(
    `Expected a finite number at line 4, offset ${source.indexOf("-ctx.n")} (negate#0)`,
  )
  for (const n of [undefined, null, true, "2", 2n, NaN, Infinity, -Infinity]) {
    expect(() => run("add", n)).toThrow(addError)
    expect(() =>
      loaded.bundle.evaluateRuleset("add", { context: { n: 1, next: n }, event: {} }),
    ).toThrow(addError)
    expect(() => run("negate", n)).toThrow(negateError)
  }
  expect(run("negate", 0).value).toBe(0)
  expect(() => run("read", undefined)).toThrow(
    new TypeError("Missing required value: read#0 ctx.n"),
  )
})
