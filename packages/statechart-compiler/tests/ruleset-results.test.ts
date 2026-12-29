import { execFileSync } from "node:child_process"
import { compileDualFixture } from "./dual-fixture.js"
import { expect, test } from "vite-plus/test"
import {
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"

const source = `
data Route { Fast Manual }
newtype Id = number
machine Desk {
  context { score: number = 90 }
  events { RUN(id: Id, names: string[], detail: { memo?: string }) }
  predicate positive(n: number) { n > 0 }
  facts { total = ctx.score + 1 }
  ruleset guard { _ => positive(ctx.score) }
  ruleset eligible { ctx.score >= 90 => true _ => false }
  ruleset route { ctx.score >= 90 => Route.Fast _ => Route.Manual }
  ruleset id(event: RUN) { _ => event.id }
  ruleset text(event: RUN) { event.detail is { memo } if memo is string => memo _ => "none" }
  ruleset items strategy collect { true => "ok" | true => "ok" }
  ruleset matrix(event: RUN) strategy collect { true => event.names }
  ruleset fallback { ctx.score >= 90 => facts.total _ => -1 }
  ruleset counter strategy count { true | false }
  ruleset sum strategy sum { true => 1 }
  ruleset max strategy max { false => 1 _ => 0 }
  initial Open
  state Open { on RUN [ruleset eligible and ruleset guard] -> Pick }
  choice Pick { match route { Route.Fast => Done Route.Manual => Open } }
  final Done
}`

test("local inference works for guards, selectors, positive captures and nested arrays", async () => {
  const report = await outlineStatechartSource(source)
  expect(report.diagnostics).toEqual([])
  expect(
    Object.fromEntries(report.machines[0]!.rulesets.map((r) => [r.name, r.returnType])),
  ).toEqual({
    guard: "boolean",
    eligible: "boolean",
    route: "Route",
    id: "Id",
    text: "string",
    items: "string[]",
    matrix: "string[][]",
    fallback: "number",
    counter: "number",
    sum: "number",
    max: "number",
  })
  const { results, ok } = await evalStatechartSource(source, {
    context: { score: 90 },
    event: { type: "RUN", id: { _tag: "Id", value: 9 }, names: ["a", "b"], detail: { memo: "" } },
  })
  expect(ok).toBe(true)
  expect(results.text?.value).toBe("")
  expect(results.items?.value).toEqual(["ok", "ok"])
  expect(results.matrix?.value).toEqual([["a", "b"]])
  expect(results.matrix?.matchedArms.map((a) => [a.ruleId, a.result])).toEqual([
    ["matrix#0", ["a", "b"]],
  ])
})

test("inferred rule signatures survive strict compilation and run in each entry", async ({
  onTestFinished,
}) => {
  const dir = await compileDualFixture(
    source,
    onTestFinished,
    `
 import assert from "node:assert/strict"
 import { rulesDesk, Id, type Route } from "./src/index.js"
 import { rulesDesk as effect } from "./src/effect.js"
 import { rulesDesk as standalone } from "./src/rules.js"
 const context = {score: 90}
 const event = {type:"RUN" as const,id:Id(9),names:["a","b"],detail:{memo:""}}
 for (const rules of [rulesDesk,effect,standalone]) {
    const tags: string[] = rules.evalRule_items({context})
    const trace = rules.evalRule_matrixWithTrace({context,event})
    const names: string[][] = trace.value
    const item: string[] = trace.matchedArms[0]!.result
    const route: Route = rules.evalRule_route({context})
    const label: string = rules.evalRule_text({context,event})
    const ready: boolean = rules.evalRule_eligible({context})
    const amount: number = rules.evalRule_fallback({context})
    // @ts-expect-error The result is neither a single element nor any.
    const bad: string = rules.evalRule_items({context})
    assert.deepEqual([tags, names, item, route._tag, label, ready, amount],[["ok","ok"],[["a","b"]],["a","b"],"Fast","",true,91])
 }
 `,
  )
  execFileSync(process.execPath, ["--disallow-code-generation-from-strings", "consumer.mjs"], {
    cwd: dir,
    stdio: "inherit",
  })
}, 40000)

test.each([
  ["{ _ => Option.None }", "ruleset-result-inference"],
  ["{ _ => null }", "ruleset-result-inference"],
  ["{ _ => ctx.x }", "ruleset-result-inference"],
  ["{ _ => ctx.row.note }", "ruleset-result-inference"],
  ["{ _ => ctx.row }", "ruleset-result-inference"],
  ['{ true => "a" _ => 1 }', "ruleset-result-inference"],
  ['strategy collect { true => "x" | true => false }', "ruleset-result-inference"],
  ["fails string { _ => Result.Ok(1) }", "ruleset-fails-type"],
  ['strategy collect -> string { _ => "x" }', "collect-result-array"],
  ['strategy collect -> string | number { _ => "x" }', "collect-result-array"],
])("uncertain or obsolete result %s has an actionable error", async (suffix, code) => {
  const report = await validateStatechartSource(
    `machine M { context { x: unknown = "x" row: { note?: string } } ruleset r ${suffix} }`,
  )
  expect(report.ok).toBe(false)
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({ severity: "error", code, message: expect.stringContaining("->") }),
  )
})

test("array aliases, nested arrays and explicit results retain their whole result type", async () => {
  const report = await evalStatechartSource(
    `type Names = string[]
 machine M {
   context { names: Names }
   ruleset a strategy collect -> Names { false => "x" }
   ruleset b strategy collect -> Array<Names> { true => ctx.names }
   ruleset c strategy collect -> (string | number)[] { true => 0 | true => "x" }
   ruleset d -> Option<string> { _ => Option.None }
   ruleset e -> number fails string { _ => Result.Ok(2) }
 }`,
    { context: { names: ["A", "B"] } },
  )
  expect(report.diagnostics).toEqual([])
  expect(report.results.a).toMatchObject({ value: [], matchedArms: [] })
  expect(report.results.b?.value).toEqual([["A", "B"]])
  expect(report.results.c?.value).toEqual([0, "x"])
  expect(report.results.d?.value).toMatchObject({ _tag: "None" })
  expect(report.results.e?.value).toMatchObject({ _tag: "Ok", value: 2 })
})
