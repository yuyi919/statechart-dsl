import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

async function errors(source: string) {
  const { diagnostics } = await validateStatechartSource(source)
  return diagnostics.filter((d) => d.severity === "error").map((d) => d.message)
}

function guarded(declaration: string, transition = "on GO [ruleset ready] -> B") {
  return `type Flag = boolean
  machine M {
    type Active = (Flag)
    events { GO(ok: boolean) }
    guards { ready }
    ${declaration}
    initial A
    state A { ${transition} }
    final B
  }`
}

test.each(["-> Flag", ""])(
  "a guard accepts a boolean alias as a declared or inferred result (%s)",
  async (signature) => {
    const source = guarded(
      `ruleset ready(flag: Flag) ${signature} { _ => flag }`,
      "on GO [ruleset ready(event.ok)] -> B",
    )
    expect(await errors(source)).toEqual([])
  },
)

test.each(["-> boolean", "strategy first -> Active", "-> true | false"])(
  "a guard selects a local ruleset %s even with a homonymous host guard",
  async (signature) => {
    const source = guarded(
      `ruleset ready(event: GO) ${signature} { _ => event.ok }`,
      "on GO [ruleset ready(event)] -> B",
    )
    expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  },
)

test.each([
  ["strategy collect -> boolean[] { _ => true }", /strategy 'first'/],
  ["strategy max -> number { _ => 1 }", /strategy 'first'/],
  ["strategy sum -> number { _ => 1 }", /strategy 'first'/],
  ["-> boolean fails unknown { _ => Result.Ok(true) }", /fails/],
  ['-> string { _ => "true" }', /boolean/],
  ["-> any { _ => true }", /boolean/],
  ["-> unknown { _ => true }", /boolean/],
  ["-> boolean | undefined { _ => true }", /boolean/],
  ["-> boolean { event.ok => true !event.ok => false }", /wildcard '_'/],
] as const)("rejects an ineligible rule at the reference for %s", async (signature, message) => {
  const source = guarded(`ruleset ready ${signature}`)
  const { diagnostics } = await validateStatechartSource(source)
  const issue = diagnostics.find((d) => d.severity === "error" && message.test(d.message))
  expect(issue).toBeDefined()
  const line = source.split("\n")[issue!.line - 1]!
  expect(line.slice(issue!.column - 1, issue!.endColumn - 1)).toBe("ready")
  expect(line).toContain("[ruleset ready]")
})

test("a guard cannot use a ruleset from a sibling machine", async () => {
  const source = `${guarded("")} machine Other { ruleset ready -> boolean { _ => true } }`
  expect(await errors(source)).toEqual([expect.stringMatching(/resolve.*RulesetDecl.*ready/i)])
})

test.each([
  "guard ready and ruleset ready",
  "ruleset ready or guard ready",
  "not ruleset ready",
  "!(ruleset ready)",
])("eligible ruleset leaves can mix with homonymous host guards in [%s]", async (expr) => {
  const source = guarded("ruleset ready -> boolean { _ => true }", `on GO [${expr}] -> B`)
  expect(await errors(source)).toEqual([])
  expect(await errors(source.replace("_ => true", "true => true"))).toContainEqual(
    expect.stringContaining("explicit wildcard"),
  )
})

const calls = `machine M {
  events { GO(n: number) OTHER(message: string) }
  guards { enabled valid(n: number) failed(reason: unknown) }
  actors { load: Promise<{ n: number }> }
  initial A(1)
  state A(limit: number) {
    on GO [guard enabled or not (guard valid(event.n) and !guard valid(input.limit))] -> B
    after 2s [guard enabled and guard valid(input.limit)] -> B
    timeout 3s [!guard valid(input.limit)] -> B
    invoke load {
      onDone [guard enabled and guard valid(event.output.n)] -> B
      onError [guard enabled and guard failed(event.error)] -> B
    }
  }
  final B
}`

test("host calls read the exact event, local input and awaited success", async () => {
  expect((await validateStatechartSource(calls)).diagnostics).toEqual([])
})

test.each([
  ["valid(event.n)", "valid", /Guard 'valid' expects 1/],
  ["valid(event.n)", 'valid("bad")', /not assignable.*number/],
  ["valid(event.n)", "valid(event.message)", /Unknown field 'event.message'/],
  ["!guard valid(input.limit)", "!guard valid(input.other)", /Unknown field 'input.other'/],
  [
    "after 2s [guard enabled and guard valid(input.limit)",
    "after 2s [guard enabled and guard valid(event.n)",
    /Unknown field 'event.n'/,
  ],
  [
    "timeout 3s [!guard valid(input.limit)",
    "timeout 3s [!guard valid(event.n)",
    /Unknown field 'event.n'/,
  ],
  ["valid(event.output.n)", "valid(event.n)", /Unknown field 'event.n'/],
  ["valid(event.output.n)", "valid(event.error)", /Unknown field 'event.error'/],
  ["failed(event.error)", "valid(event.error)", /not assignable.*number/],
  ["failed(event.error)", "valid(event.output.n)", /Unknown field 'event.output.n'/],
] as const)("checks every leaf replacing %s with %s", async (before, after, message) => {
  expect(await errors(calls.replace(before, after))).toEqual([expect.stringMatching(message)])
})

test("container completion has neither application payload nor invoke output", async () => {
  const source = guarded(
    "",
    "final Inner onDone [guard ready and guard valid(event.type)] -> B",
  ).replace("guards { ready }", "guards { ready valid(value: string) }")
  expect(await errors(source)).toEqual([])
  for (const path of ["event.ok", "event.output"])
    expect(await errors(source.replace("event.type", path))).toEqual([`Unknown field '${path}'.`])
})

test("a child success guard reads only the declared output before match binds names", async () => {
  const source = `machine Child { output: number initial F final F output 1 }
    machine M {
      guards { enabled valid(n: number) }
      initial A
      state A { invoke job: Child {
        onDone [guard enabled and guard valid(event.output)] -> match event.output { _ => B }
        onError [guard enabled and !guard valid(1)] -> B
      } }
      final B
    }`
  expect(await errors(source)).toEqual([])
  const withBinding = source
    .replace("output: number", "output: { n: number }")
    .replace("output 1", "output ctx.result")
    .replace("initial F", "context { result: { n: number } } initial F")
    .replace("_ => B", "{ n } => B")
    .replace("valid(event.output)", "valid(n)")
  expect(await errors(withBinding)).toEqual([expect.stringMatching(/unavailable value 'n'.*Child/)])
  expect(await errors(source.replace("!guard valid(1)", "!guard valid(event.output)"))).toEqual([
    expect.stringMatching(/Unknown field 'event.output'.*Child/),
  ])
})

test("rule bindings and facts stay inside the guard, even for ordinary action calls", async () => {
  const source = guarded(
    `actions { log(x: boolean) }
    facts(event: GO) { active = event.ok }
    ruleset ready(event: GO) -> boolean { event is { ok } if ok => true _ => false }`,
    "on GO [ruleset ready(event)] -> B / log(ok), log(facts.active)",
  )
  expect(await errors(source)).toEqual([
    "Unknown or unavailable value 'ok'.",
    "Unknown or unavailable value 'facts.active'.",
  ])
})

test("grouping one host call still checks its argument against the exact event", async () => {
  const model = guarded("", "on GO [((guard valid(event.bad)))] -> B")
    .replace("guards { ready }", "guards { valid(n: number) }")
    .replace("GO(ok: boolean)", "GO(ok: boolean) OTHER(bad: number)")
  expect(await errors(model)).toEqual([expect.stringMatching(/Unknown field 'event.bad'/)])
  expect(await errors(model.replace("event.bad", '"x"'))).toEqual([
    expect.stringMatching(/not assignable.*number/),
  ])
})

test("composing a guard does not make rule facts available in the same or next handler", async () => {
  const source = guarded(
    "actions { log(ok: boolean) } facts(event: GO) { available = event.ok }",
    "on GO [guard ready and guard ready] -> B / log(facts.available) on GO / log(facts.available)",
  )
  expect(await errors(source)).toEqual(
    Array(2).fill("Unknown or unavailable value 'facts.available'."),
  )
})

test.each(["not (", "guard enabled or", "!guard valid(event.", "ruleset", "ruleset ready and"])(
  "diagnoses an unfinished editor guard ending in %s without throwing",
  async (fragment) => {
    const messages = await errors(calls.slice(0, calls.indexOf("[guard enabled") + 1) + fragment)
    expect(messages.length).toBeGreaterThan(0)
    expect(messages.join()).not.toMatch(/exception|TypeError|failed to validate/i)
  },
)

test.each([
  "on OTHER",
  "after 1s",
  "timeout 1s",
  "onDone",
  "invoke load { onDone",
  "invoke load { onError",
])("rejects a guaranteed missing required result on %s at the guard reference", async (kind) => {
  const transition = `${kind} [ruleset ready(event)] -> B`
  const domain = kind === "on OTHER" ? "GO | OTHER" : "GO"
  const source = guarded(
    `actors { load: boolean }
    facts(event: ${domain}) { copied = event.ok }
    ruleset ready(event: ${domain}) -> boolean { _ => facts.copied }`,
    kind.startsWith("invoke")
      ? transition + " }"
      : kind === "onDone"
        ? "final Inner " + transition
        : transition,
  ).replace("GO(ok: boolean)", kind === "on OTHER" ? "GO(ok: boolean) OTHER" : "GO(ok: boolean)")
  const { diagnostics } = await validateStatechartSource(source)
  const warnings = diagnostics.filter((d) => d.code === "missing-event-field")
  if (kind === "on OTHER") {
    expect(warnings).toEqual([
      expect.objectContaining({ severity: "warning", message: expect.stringContaining("'OTHER'") }),
    ])
  } else expect(warnings).toEqual([])
  const issues = diagnostics.filter((d) => d.severity === "error")
  const business = kind === "on OTHER"
  const reason = business ? /ready.*event.ok/ : /lifecycle or initial/
  expect(issues).toEqual([
    expect.objectContaining({
      code: business ? "missing-guard-event-field" : "rule-event-domain",
      message: expect.stringMatching(reason),
    }),
  ])
  const issue = issues[0]!
  expect(source.split("\n")[issue.line - 1]!.slice(issue.column - 1, issue.endColumn - 1)).toBe(
    "ready",
  )
  const nested = source.replace(
    "[ruleset ready(event)]",
    "[guard ready or !(not ruleset ready(event))]",
  )
  expect(await errors(nested)).toEqual([expect.stringMatching(reason)])
  const gated = source.replace("_ => facts.copied", 'event.type == "GO" => facts.copied _ => false')
  const expected = business ? [] : [expect.stringMatching(reason)]
  expect(await errors(gated)).toEqual(expected)
  expect(
    await errors(gated.replace("[ruleset ready(event)]", "[guard ready and ruleset ready(event)]")),
  ).toEqual(expected)
})

test.each([
  ["onDone", "output"],
  ["onError", "error"],
  ["onDone", "actorId"],
])("a lifecycle %s cannot supply the application field event.%s", async (kind, field) => {
  const source = guarded(
    `actors { load: string fails unknown }
     ruleset ready(event: GO) -> boolean { _ => event.${field} }`,
    `invoke load { ${kind} [ruleset ready(event)] -> B }`,
  ).replace("ok: boolean", `${field}: boolean`)
  expect(await errors(source)).toEqual([expect.stringMatching(/lifecycle or initial/)])
})

test("an eventless timer can share a machine with event-only rules", async () => {
  const source = guarded(
    `ruleset ready -> boolean { _ => false }
     ruleset other(event: GO) -> boolean { _ => event.ok }`,
    "after 1s [ruleset ready] -> B",
  )
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
})

test.each([
  "event.type is string",
  "event.type",
  "event is {}",
  "facts.kind is string",
  'event.type != "GO"',
  '"GO" != facts.kind',
  "event.type == facts.kind",
  "event.type.length > 0",
  "0 < facts.kind.length",
  'not (event.type is "GO")',
])("no condition makes a business domain available to a timer: %s", async (predicate) => {
  const source = guarded(
    `facts(event: GO) { kind = event.type }
       ruleset ready(event: GO) -> boolean { ${predicate} => event.ok _ => false }`,
    "after 1s [ruleset ready(event)] -> B",
  )
  expect(await errors(source)).toEqual([expect.stringMatching(/lifecycle or initial/)])
  expect(await errors(source.replace(`${predicate} =>`, 'event.type == "GO" =>'))).toEqual([
    expect.stringMatching(/lifecycle or initial/),
  ])
})

test("matching a platform-specific timer label cannot forge a business domain", async () => {
  const source = guarded(
    'ruleset ready(event: GO) -> boolean { event.type == "GO" => false _ => event.ok }',
    "after 1s [ruleset ready(event)] -> B",
  )
  expect(await errors(source)).toEqual([expect.stringMatching(/lifecycle or initial/)])
  expect(await errors(source.replace('"GO"', '"xstate.after.1000.M.A"'))).toEqual([
    expect.stringMatching(/lifecycle or initial/),
  ])
})
