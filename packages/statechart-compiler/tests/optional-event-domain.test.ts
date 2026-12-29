import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

const model = (body: string) => `type A = string
error None
machine Optional {
  events { A(x: number) B(x: number) C(text: string) Option }
  internalEvents { CHECK }
  ${body}
}`

async function issues(body: string) {
  const { diagnostics } = await validateStatechartSource(model(body))
  return diagnostics.filter((d) => d.severity === "error")
}

const ready = `ruleset ready(event: Option<A | B>) -> boolean {
   Some(event) if event.x > 0 => true | Some(_) => false | None => false
}`

test("the header selects pattern arms without changing ordinary Some calls or the event named Option", async () => {
  expect(
    await issues(`
    predicate Some(x: number) { x > 0 }
    ruleset old(event: Option) { Some(1) => event.type | _ => "ok" }
    facts { common = 3 }
    facts(event: Option<A | B>) { positive = event is Option.Some(e) if Some(e.x) }
    ruleset price(event: Option<A>, limit: number) {
      Some({ x }) if facts.positive and x < limit => x
      | Some(event) => event.x + facts.common
      | None => 0
    }
    ${ready}
    initial Wait
    state Wait {
      on A | B [ruleset ready(Option.Some(event))] -> Route
      after 2ms [ruleset ready(Option.None)] -> Wait
    }
    choice Route { match ready(Option.Some(event)) { true => End | false => Wait } }
    final End`),
  ).toEqual([])
})

test.each([
  "ruleset which(event: Option | GO) -> string { _ => event.type }",
  "facts(event: Option | GO) { which = event.type }",
  'ruleset wrapped(event: Option<Option>) -> string { Some(e) => e.type | None => "none" }',
])("a machine event named Option is distinct from the wrapper in %s", async (body) => {
  expect(await issues(`events { GO } ${body}`)).toEqual([])
})

test("a tag comparison selects an event but only a local field check narrows a union-specific key", async () => {
  const price = (head: string) => `ruleset price(event: Option<A | C>) -> number {
    ${head} | Some(_) => 0 | None => -1
  }`
  expect(await issues(price('Some(event) if event.type == "A" => event.x'))).toContainEqual(
    expect.objectContaining({ message: "Unknown field 'event.x'." }),
  )
  expect(
    await issues(
      price('Some({x}) if x is number and (event is Option.Some(e) if e.type == "A") => x'),
    ),
  ).toEqual([])
})

test("top-level tags do not consume nominal names, nested patterns retain ordinary qualification and local narrowing", async () => {
  expect(
    await issues(`
    events { VALUE(box: Option<number>, note: string | null) }
    ruleset classify(event: Option<VALUE>) -> string {
      Some({ box: Option.Some(x), note }) if x > 0 and note is string => note
      | Some(_) => "other"
      | None => "none"
    }
    ruleset unused -> None { _ => None() }`),
  ).toEqual([])
})

test.each(["A | null", "A?", "Option<Option<A>>", "Option<A | null>", "Option<>", "Option<A> | B"])(
  "rejects the generalized domain %s",
  async (domain) => {
    expect(
      (await issues(`ruleset r(event: ${domain}) { Some(_) => 1 | None => 0 }`)).length,
    ).toBeGreaterThan(0)
  },
)

test.each([
  ["_ => true | None => false", "optional-event-pattern"],
  ["unbound => true | None => false", "optional-event-pattern"],
  ["Option.Some(x) => true | None => false", "optional-event-pattern"],
  ["Some() => true | None => false", "optional-event-pattern"],
  ["Some(value: x) => true | None => false", "optional-event-pattern"],
  ["Some(a,b) => true | None => false", "optional-event-pattern"],
  ["Some(_) => true | None() => false", "optional-event-pattern"],
  ["Some(_) => true | None if true => false", "optional-event-none"],
  ["Some(_) => true | None => true | None => false", "optional-event-none"],
  ["Some(_) if true => true | None => false", "optional-event-some"],
  ["Some({x}) => true | None => false", "optional-event-some"],
  ["Some(_) => true", "optional-event-none"],
])("requires explicit exhaustive branches for first: %s", async (arms, code) => {
  expect(await issues(`ruleset r(event: Option<A>) { ${arms} }`)).toContainEqual(
    expect.objectContaining({ code }),
  )
})

test.each(["sum", "max", "collect", "count"])(
  "requires an unconditional None for %s",
  async (strategy) => {
    const rule = `ruleset r(event: Option<A>) strategy ${strategy} { Some({x}) if x > 0${strategy === "count" ? "" : " => x"}`
    expect(await issues(rule + " }")).toContainEqual(
      expect.objectContaining({ code: "optional-event-none" }),
    )
    expect(await issues(rule + (strategy === "count" ? " | None }" : " | None => 0 }"))).toEqual([])
  },
)

test.each([
  ["on A [ruleset ready(event)] -> Wait", "rule-event-argument"],
  ["on A [ruleset ready] -> Wait", "rule-event-argument"],
  ["on A [ruleset ready(Option.Some(event.x))] -> Wait", "rule-event-argument"],
  ["on A [ruleset ready(Option.None())] -> Wait", "rule-event-argument"],
  ["after 1ms [ruleset ready(Option.Some(event))] -> Wait", "rule-event-domain"],
  ["on A | C -> match ready(Option.Some(event)) { _ => Wait }", "rule-event-domain"],
  [
    "on C -> Route } choice Route { match ready(Option.Some(event)) { _ => Wait }",
    "rule-event-domain",
  ],
])("checks calls against reachable triggers: %s", async (edge, code) => {
  expect(await issues(`${ready} initial Wait state Wait { ${edge} }`)).toContainEqual(
    expect.objectContaining({ code }),
  )
})

test.each([
  "facts(event: A) { raw = event.x } ruleset f(event: Option<A>) { Some(_) => facts.raw | None => 0 }",
  "facts(event: Option<A>) { opt = 1 } facts(event: A) { raw = facts.opt }",
  "facts(event: Option<A>) { opt = 1 } ruleset f(event: Option<A | B>) { Some(_) => 0 | None => facts.opt }",
  "facts(event: Option<A>) { opt = 1 } ruleset f(event: A) { _ => facts.opt }",
])("facts are projected only into consumers of compatible shape and subset: %s", async (body) => {
  expect(await issues(body)).toContainEqual(expect.objectContaining({ code: "fact-event-domain" }))
})

test.each([
  "Some(event) => event.x | None => event.x",
  "Some({x}) => x | Some(_) => x | None => 0",
  "Some(_) => event.x | None => 0",
  "Some(event) => event.unknown | None => 0",
])("bindings never leak across arms or unwrap the outer event by accident: %s", async (arms) => {
  expect(
    (await issues(`ruleset r(event: Option<A>) -> number { ${arms} }`)).length,
  ).toBeGreaterThan(0)
})

test.each([
  "Some({x: Some(v)}) => 1 | Some(_) => 2 | None => 3",
  "Some(_) if event is Some(v) => 1 | Some(_) => 2 | None => 3",
])("short heads do not introduce unqualified constructors elsewhere: %s", async (arms) => {
  expect(await issues(`ruleset r(event: Option<A>) { ${arms} }`)).toContainEqual(
    expect.objectContaining({
      message: expect.stringContaining("Unknown constructor pattern 'Some'"),
    }),
  )
})

test("a legacy where on the optional head still gets the targeted if migration", async () => {
  expect(await issues(ready.replace(" if ", " where "))).toContainEqual(
    expect.objectContaining({ code: "legacy-pattern-where" }),
  )
})

test("max warns only for an uncovered present case and first flags unreachable Some arms", async () => {
  const warnings = async (strategy: string, arms: string) => {
    const { diagnostics } = await validateStatechartSource(
      model(`ruleset r(event:Option<A>) strategy ${strategy} { ${arms} }`),
    )
    return diagnostics.map((d) => d.code)
  }
  expect(await warnings("max", "Some({x}) if x < 0 => x | None => 0")).toEqual([
    "max-without-fallback",
  ])
  expect(await warnings("max", "Some(event) => event.x | Some(_) => -1 | None => 0")).toEqual([])
  expect(await warnings("first", "Some(event) => event.x | None => 0 | Some(_) => -1")).toEqual([
    "unreachable-rule-arm",
  ])
})
