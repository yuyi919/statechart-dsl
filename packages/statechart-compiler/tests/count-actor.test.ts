import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { compileModuleIR, createStatechartServices, type Model } from "../src/index.js"
import { compileDualFixture } from "./dual-fixture.js"

const conditions = ["facts.repeat", "facts.repeat", "event is { value } where value > 0"]

function machine(name: string, strategy: "count" | "sum") {
  return `machine ${name} {
    events { CHECK(value: number, repeat: boolean) }
    facts(event: CHECK) { repeat = event.repeat }
    ruleset count(event: CHECK) strategy ${strategy} -> number {
      ${conditions.map((condition) => "| " + condition + (strategy === "sum" ? " => 1" : "")).join("\n")}
    }
    initial Waiting
    state Waiting {
      on CHECK -> match count(event) { 0 => Empty 1 => One 2 => Two _ => All }
    }
    final Empty final One final Two final All
  }`
}

const source = machine("Reference", "sum") + "\n" + machine("Counter", "count")

test("count lowers to unit contributions with the original condition spans", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source, { validation: true })
  expect(doc.diagnostics).toEqual([])
  const ir = compileModuleIR(doc.parseResult.value)
  const ruleset = ir.machines.find((m) => m.name === "Counter")!.rulesets[0]!
  expect(ruleset.strategy).toBe("count")
  expect(ruleset.arms.map(({ source: { start, end } }) => source.slice(start, end))).toEqual(
    conditions.map((condition) => "| " + condition),
  )
  expect(ruleset.arms.map(({ result }) => result)).toEqual(
    conditions.map(() => ({ kind: "literal", value: 1 })),
  )
  expect(ir).toStrictEqual(JSON.parse(JSON.stringify(ir)))
})

test("Pure and Effect route on count and expose the same evidence as unit-weight sum", async ({
  onTestFinished,
}) => {
  const harbor = readFileSync(
    new URL("../../../examples/models/fog-harbor/fog-harbor.sc", import.meta.url),
    "utf8",
  )
  const consumer = readFileSync(join(import.meta.dirname, "count-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture(harbor + "\n" + source, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
