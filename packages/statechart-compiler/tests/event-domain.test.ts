import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

const model = (body: string) => `type A = string
machine Demo {
  events { A(x: number) B(x: number) OTHER(x: string) event }
  internalEvents { CHECK(x: number) }
  emitted { OUT }
  ${body}
}`

async function errors(body: string) {
  const { diagnostics } = await validateStatechartSource(model(body))
  return diagnostics.filter((d) => d.severity === "error")
}

test("the slot binds only machine events and narrows fields independently of ordinary types", async () => {
  expect(
    await errors(`
    facts(event: A | B | CHECK) { twice = event.x * 2 }
    facts { common = 2 }
    facts(event: A | B) { value = facts.twice + facts.common }
    ruleset ready(event: A | B) -> boolean { facts.value > 0 => true _ => false }
    ruleset checked(event: CHECK) -> number { _ => facts.twice }
    ruleset label(event: OTHER) -> A { _ => event.x }
    ruleset event(event: event) -> string { _ => event.type }
    initial Wait
    state Wait { on A | B [ruleset ready(event)] -> Route }
    choice Route { match ready(event) { true => End | false => Wait } }
    final End`),
  ).toEqual([])
})

test.each([
  ["facts { v = event.x }", "missing-event-domain"],
  ["ruleset r -> string { _ => event.type }", "missing-event-domain"],
  ["facts(event: A) { x = 1 } facts { y = facts.x }", "fact-event-domain"],
  [
    "facts(event: A) { x = 1 } ruleset r(event: A | B) -> number { _ => facts.x }",
    "fact-event-domain",
  ],
  ["ruleset r(event: A | A) -> number { _ => 1 }", "duplicate-domain-event"],
  ["ruleset r(event: event) -> number { _ => event.x }", "event-domain-field"],
  [
    "ruleset r(event: A) -> boolean { _ => true } initial W state W { on A [ruleset r] -> W }",
    "rule-event-argument",
  ],
  [
    "ruleset r -> boolean { _ => true } initial W state W { on A [ruleset r(event)] -> W }",
    "rule-event-argument",
  ],
  [
    "ruleset r(event: A) -> boolean { _ => true } initial W state W { on A [ruleset r(event.x)] -> W }",
    "rule-event-argument",
  ],
  [
    "ruleset r(event: A) -> boolean { _ => true } initial W state W { on A | B [ruleset r(event)] -> W }",
    "rule-event-domain",
  ],
  [
    "ruleset r(event: A) -> boolean { _ => true } initial W state W { on B -> match r(event) { _ => W } }",
    "rule-event-domain",
  ],
  [
    "ruleset r(event: A) -> boolean { _ => true } initial W state W { after 1ms [ruleset r(event)] -> W }",
    "rule-event-domain",
  ],
  [
    "context { k: number = 0 } initial W choice W { match ctx.k(event) { _ => End } } final End",
    "rule-event-argument",
  ],
] as const)("rejects %s at the use site", async (source, code) => {
  expect(await errors(source)).toContainEqual(expect.objectContaining({ code }))
})

test("outer arms use their actual triggers independently of the selector", async () => {
  const route = `facts(event: A) { x = event.x }
    ruleset yes -> boolean { _ => true }
    initial W state W { on A -> C }
    choice C { match yes { _ => D } }
    choice D { match yes { _ => End(facts.x) } }
    state End(n:number) {}`
  expect(await errors(route)).toEqual([])
  for (const enter of ["on B -> C", "after 1ms -> C"]) {
    const source = route.replace("on A -> C", "on A -> C " + enter)
    expect(await errors(source)).toContainEqual(
      expect.objectContaining({ code: "fact-event-domain" }),
    )
  }
})

test("the slot cannot bind emitted or foreign names and is not a TypeExpr", async () => {
  for (const tag of ["OUT", "string", "Option<A>", "A?", "A | null", "event.A", "Unknown"])
    expect((await errors(`ruleset r(event: ${tag}) -> number { _ => 1 }`)).length).toBeGreaterThan(
      0,
    )
})

test("fact aliases project to the consumer's declared subset, including inferred payloads", async () => {
  const shared = `facts(event: A | B | OTHER) { raw = event.x copy = facts.raw boxed = Option.Some(facts.copy) }`
  expect(
    await errors(`${shared}
    facts(event: A | B) { plus = facts.copy + 1 }
    ruleset numberOnly(event: A) -> number { _ => facts.plus }
    ruleset textOnly(event: OTHER) -> string { _ => facts.copy }
    ruleset wrapped(event: B) -> Option<number> { _ => facts.boxed }`),
  ).toEqual([])
  expect(
    await errors(`${shared} ruleset wrong(event: OTHER) -> number { _ => facts.copy }`),
  ).toMatchObject([{ message: expect.stringContaining("not assignable") }])
  expect(await errors("ruleset wrong(event: A) -> number { _ => event.absent }")).toMatchObject([
    { code: "event-domain-field" },
  ])
})

test("closed event records diagnose unknown nested keys once in facts, conditions and results", async () => {
  const base =
    "type Row = { price: number } machine Lines { events { ORD(line:Row) OPEN(line:unknown) } "
  for (const expression of [
    "facts(event: ORD) { n = event.line.prcie }",
    "ruleset r(event: ORD) -> boolean { event.line.prcie > 0 => true _ => false }",
    "ruleset r(event: ORD) -> number { _ => event.line.prcie }",
    "ruleset r(event: ORD) -> boolean { event.bad.zz is string => true _ => false }",
  ]) {
    const src = base + expression + " }"
    const { diagnostics } = await validateStatechartSource(src)
    expect(diagnostics, expression).toMatchObject([
      { code: "event-domain-field", severity: "error" },
    ])
    const d = diagnostics[0]!
    expect(src.slice(d.column - 1, d.endColumn - 1)).toBe(
      expression.includes("prcie") ? "prcie" : "bad",
    )
  }
  const open = await validateStatechartSource(
    base + "facts(event: ORD | OPEN) { key = event.line.dynamic } }",
  )
  expect(open.diagnostics).toEqual([])
})

test("an unreachable choice has no incoming trigger, unlike initial and timed entries", async () => {
  const body = `ruleset r(event: A) -> boolean { _ => true }
    initial Wait
    state Wait { on A -> End }
    choice Unreached { match r(event) { _ => End } }
    final End`
  const { diagnostics } = await validateStatechartSource(model(body))
  expect(diagnostics).toEqual([
    expect.objectContaining({ code: "unreachable-state", severity: "warning" }),
  ])
  expect(await errors(body.replace("match r(event)", "match r"))).toMatchObject([
    { code: "rule-event-argument" },
  ])
  for (const reachable of [
    body.replace("initial Wait", "initial Unreached"),
    body.replace("on A -> End", "on A -> Unreached after 1ms -> Unreached"),
  ]) {
    expect(await errors(reachable)).toMatchObject([{ code: "rule-event-domain" }])
  }
})
