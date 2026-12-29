import { readFileSync } from "node:fs"
import { expect, test } from "vite-plus/test"
import { outlineStatechartSource, validateStatechartSource } from "../src/browser.js"

const source = readFileSync(
  new URL("../../../examples/models/features/rule-inputs.sc", import.meta.url),
  "utf8",
)

async function errors(body: string) {
  const result = await validateStatechartSource(`type A = string
machine M {
  events { A(n: number) B(n: number) C(label: string) }
  context { memo: { note?: string } }
  facts { amount = 3 }
  ${body}
}`)
  return result.diagnostics.filter((d) => d.severity === "error")
}

test("typed business input is separate from the event domain, result and host slots", async () => {
  const report = await outlineStatechartSource(source)
  expect(report.diagnostics).toEqual([])
  const machine = report.machines[0]!
  expect(machine.rulesets).toMatchObject([
    { name: "open", parameter: { name: "policy", type: "ReviewPolicy" }, returnType: "boolean" },
    {
      name: "route",
      eventDomain: ["APPLY", "RETRY"],
      parameter: { name: "policy", type: "ReviewPolicy" },
      returnType: "Lane",
    },
    {
      name: "reasons",
      parameter: { name: "policy", type: "ReviewPolicy" },
      returnType: "string[]",
    },
  ])
  expect(machine.contracts?.slots).toEqual([])
})

test("business names have block scope, unions and inner patterns shadow the parameter", async () => {
  expect(
    await errors(`
    ruleset same(event: A | B, label: A) { _ => label }
    ruleset keyed(if: number | null) { if is number => true _ => false }
    ruleset pick(requires: { key: string }) { _ => requires.key }
    ruleset local(event: A, n: string) { event is { n } if n > 0 => n _ => 0 }
    ruleset allowed(amount: number) { amount > 1 => true _ => false }
    initial Open
    state Open {
      on A | B [not ruleset allowed(event.n + 1)] -> End
      on A | B -> match same(event, "a") { _ => Gate }
    }
    choice Gate { match allowed(event.n) { true => Open | false => End } }
    final End`),
  ).toEqual([])
})

test.each([
  "ruleset r(a: number, b: string)",
  "ruleset r(a: number, event: A)",
  "ruleset r(event: A, x: number, y: string)",
  "ruleset r(event: A, event: B)",
  "ruleset r(event: Option<Option<A>>)",
  "ruleset r(event: number)",
  "ruleset r(x)",
  "ruleset r()",
  "ruleset r(ctx: number)",
  "ruleset r(input: number)",
  "ruleset r(facts: number)",
  "ruleset r(context: number)",
  "ruleset r(x: Unknown)",
])("%s is not a valid business parameter list", async (signature) => {
  expect((await errors(signature + " -> number { _ => 0 }")).length).toBeGreaterThan(0)
})

test.each([
  ["open", "rule-argument-count"],
  ["open(1,2)", "rule-argument-count"],
  ["open(event)", "rule-argument-scope"],
  ["open(facts.amount)", "rule-argument-scope"],
  ["open(facts.amount + 1)", "rule-argument-scope"],
  ['open("x")', "rule-argument-type"],
  ["label(ctx.memo.note)", "possibly-undefined"],
  ["gate(event)", "rule-argument-count"],
  ["gate(1, event)", "rule-event-argument"],
  ["gate(event, false)", "rule-argument-type"],
  ["gate(event, event)", "rule-argument-scope"],
])("validate each selector position for %s", async (call, code) => {
  for (const route of [
    `on A [ruleset ${call}] -> End }`,
    `on A -> match ${call} { _ => End } }`,
    `on A -> Go } choice Go { match ${call} { _ => End } }`,
  ]) {
    const diagnostics = await errors(`
      ruleset open(n: number) { _ => true }
      ruleset label(n: string) { _ => true }
      ruleset gate(event: A, n: number) { _ => true }
      initial S state S { ${route} final End`)
    expect(diagnostics, route).toContainEqual(expect.objectContaining({ code }))
  }
})

test("validate per-trigger payloads, lexical isolation and the ban on nested rule calls", async () => {
  for (const suffix of [
    "ruleset alien { _ => n }",
    "ruleset other { _ => open(1) }",
    "ruleset open(s: string) { _ => false }",
    "initial S state S { on A | C [ruleset open(event.n)] -> S }",
    "initial S state S { on A -> D after 1ms -> D } choice D { match open(event.n) { _ => S } }",
    "initial S state S { on A | C -> D } choice D { match open(event.n) { _ => S } }",
  ])
    expect(
      (await errors("ruleset open(n: number) { _ => true } " + suffix)).length,
      suffix,
    ).toBeGreaterThan(0)
})

test("private errors stay inside the machine, including through aliases and inferred results", async () => {
  const declarations = "error Secret type Row = { reason: Option<Secret> } "
  for (const table of [
    "ruleset a(x: Row[]) { _ => 0 }",
    "ruleset a -> Secret { _ => Secret() }",
    "ruleset a { _ => Secret() }",
    "ruleset a -> number fails Secret { _ => Result.Err(Secret()) }",
    "internalEvents { E } ruleset a(event: E | A, x: Secret) { _ => false }",
  ])
    expect(await errors(declarations + table)).toContainEqual(
      expect.objectContaining({
        code: "private-error-exposure",
        message: expect.stringMatching(/Secret.*module top level/),
      }),
    )
  expect(
    await errors(declarations + "internalEvents { E } ruleset a(event: E, x: Secret) { _ => x }"),
  ).toEqual([])
})

test("business values may use invocation outputs, never runtime-specific trigger labels", async () => {
  const declarations =
    "actors { load: string } ruleset verify(msg: string) { _ => true } initial S "
  const invocation = (field: string) =>
    `state S { invoke load { onDone [ruleset verify(event.${field})] -> Done } } final Done`
  expect(await errors(declarations + invocation("output"))).toEqual([])
  expect(await errors(declarations + "state S { on A [ruleset verify(event.type)] -> S }")).toEqual(
    [],
  )
  for (const use of [
    invocation("type"),
    "state S { after 1s [ruleset verify(event.type)] -> S }",
    "state S { on A -> C after 1s -> C } choice C { match verify(event.type) { _ => S } }",
  ]) {
    expect(await errors(declarations + use)).toContainEqual(
      expect.objectContaining({ code: "rule-argument-scope" }),
    )
  }
})
