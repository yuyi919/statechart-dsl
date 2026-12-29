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
  for (const tag of ["OUT", "string", "Option<A>", "A | null", "event.A", "Unknown"])
    expect((await errors(`ruleset r(event: ${tag}) -> number { _ => 1 }`)).length).toBeGreaterThan(
      0,
    )
})
