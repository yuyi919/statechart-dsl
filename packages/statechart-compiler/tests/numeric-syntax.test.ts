import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"
import { resolvePatternBinding } from "../src/language/module-symbols.js"
import { isCallOrPathValue } from "../src/language/generated/ast.js"

const services = createStatechartServices(EmptyFileSystem).Statechart
const parseSource = parseHelper<Model>(services)
let moduleId = 0
const parse = (source: string, options?: { validation: boolean }) =>
  parseSource(source, { ...options, documentUri: `memory:///numeric-${++moduleId}/model.sc` })
async function diagnostics(source: string) {
  const doc = await parse(source, { validation: true })
  return (
    doc.diagnostics?.map((d) => ({
      code: d.code,
      text: doc.textDocument.getText(d.range),
      message: d.message,
      severity: d.severity,
    })) ?? []
  )
}
const rule = (value: string) => `machine M {
  context { n: number = 2 b: boolean = true t: Option<number> = Option.Some(4) }
  ruleset r -> number { _ => ${value} }
}`

test("numeric values keep signed literals, group precedence, and associate on the left", async () => {
  expect(services.parser.LangiumParser.definitionErrors).toEqual([])
  const doc = await parse(rule("-ctx.n + 6 / 3 * 2--1 - -(0.5 + 3.14)"), { validation: true })
  expect(doc.diagnostics).toEqual([])
  const arm = doc.parseResult.value.machines[0]!.rulesets[0]!.arms[0]!
  expect(arm.result).toMatchObject({
    $type: "Arithmetic",
    op: "-",
    left: {
      op: "-",
      left: {
        op: "+",
        left: { $type: "Negated", operand: { path: "ctx.n" } },
        right: { op: "*", left: { op: "/" } },
      },
      right: { value: { $type: "NumberLiteral", negative: true, value: 1 } },
    },
    right: {
      $type: "Negated",
      operand: {
        nested: {
          subject: { op: "+", left: { value: { value: 0.5 } }, right: { value: { value: 3.14 } } },
        },
      },
    },
  })
})

test("numeric tokens preserve durations, names and signed literal positions", async () => {
  expect(
    await diagnostics(`type Fraction = -0.5 | 0.25
    machine M { context { n: number = 1_000foo: number = 2 _1: Fraction = -0.5 }
      ruleset small -> number { ctx._1 is -0.5 => ctx._000foo + 0.0000001 _ => 0 }
      initial A(-0.25) state A(n: number) { after 500ms -> B } final B
    }`),
  ).toEqual([])
  for (const input of [
    "1_000",
    "1__0",
    "1_",
    ".5",
    "1.",
    "1e3",
    "ctx.5",
    "500ms",
    "+1",
    "1 ? 2 : 3",
  ]) {
    expect(
      (await diagnostics(rule(input))).some((d) => d.severity === 1),
      input,
    ).toBe(true)
  }
  for (const delay of ["0.5s", "1_000ms", "1 + 2"]) {
    expect(
      (await diagnostics(`machine M { initial A state A { after ${delay} -> B } final B }`)).some(
        (d) => d.severity === 1,
      ),
    ).toBe(true)
  }
})

test("zero divisors include constant subexpressions, immutable facts and literal types", async () => {
  for (const divisor of ["0", "-0.0", "(2 - 2)", "-(3 * 0)", "(1 / 2 - 0.5)"]) {
    expect(await diagnostics(rule("ctx.n / " + divisor))).toContainEqual(
      expect.objectContaining({ code: "division-by-zero", text: divisor, severity: 1 }),
    )
  }
  const source = `machine M { context { z: 0 = 0 }
    facts { d = -facts.one + 1 one = 1 }
    ruleset r -> number { true => 3 / facts.d _ => 1 / ctx.z }
  }`
  expect(
    (await diagnostics(source)).filter((d) => d.code === "division-by-zero").map((d) => d.text),
  ).toEqual(["facts.d", "ctx.z"])
  expect(await diagnostics(rule("1 / ctx.n").replace("n: number = 2", "n: number = 0"))).toEqual([])
})

test("reject non-finite literals before lowering, including types and patterns", async () => {
  const huge = "9".repeat(310)
  const errors = await diagnostics(`type Impossible = ${huge}
    machine M { context { n: number = -${huge} }
      ruleset r -> number { ctx.n is ${huge} => ${huge} _ => 0 }
      initial A state A { after ${huge}h -> B } final B
    }`)
  expect(errors.filter((d) => d.code === "non-finite-number" && d.severity === 1)).toHaveLength(4)
  expect(errors).toContainEqual(
    expect.objectContaining({ code: "non-finite-duration", severity: 1 }),
  )
})

test("only numeric values enter arithmetic or a value group", async () => {
  for (const expr of [
    '"1" + "2"',
    "ctx.b * 2",
    "-ctx.t",
    "2 + null",
    "(ctx.n > 0) + 2",
    "-(ctx.t is Option.Some(x))",
    "(ctx.b and true)",
    "(true)",
  ]) {
    expect(
      (await diagnostics(rule(expr))).map((d) => d.code),
      expr,
    ).toContain("numeric-operand")
  }
  for (const expr of ["(ctx.n > 0)", "(not false)", "(ctx.t is Option.Some(x))", "(ctx.b)"]) {
    const source = rule("1").replace(
      "ruleset r -> number { _ => 1 }",
      `events { GO } initial A state A { on GO assign { b = ${expr} } }`,
    )
    expect(
      (await diagnostics(source)).map((d) => d.code),
      expr,
    ).toContain("numeric-operand")
  }
  for (const type of ["number | null", "unknown", "string", "number | boolean", "any"]) {
    const source = `machine M { events { GO(n: ${type}) } ruleset r(event: GO) -> number { _ => event.n + 2 } }`
    expect(
      (await diagnostics(source)).map((d) => d.code),
      type,
    ).toContain("numeric-operand")
  }
})

test("initial and context defaults stay static through nested constructors", async () => {
  for (const value of ["1 + 2", "-(1)", "(1)"]) {
    for (const body of [
      `context { n: number = ${value} }`,
      `context { n: Option<number> = Option.Some(${value}) }`,
      `initial A(Option.Some(${value})) state A(x: Option<number>)`,
    ]) {
      expect(
        (await diagnostics(`machine M { ${body} }`)).map((d) => d.code),
        body,
      ).toContain("static-numeric-expression")
    }
  }
  for (const model of [
    "type X = 1 + 2",
    "machine M { ruleset r -> number { 3 is 1 + 2 => 3 _ => 0 } }",
  ]) {
    expect((await parse(model)).parseResult.parserErrors.length).toBeGreaterThan(0)
  }
})

test("condition groups preserve direct pattern scope, but never export across boolean operators", async () => {
  const model = rule("0").replace(
    "_ => 0",
    "((ctx.t is Option.Some(ctx) where ctx + 1 > 0)) => ctx _ => 0",
  )
  const doc = await parse(model, { validation: true })
  expect(doc.diagnostics).toEqual([])
  const expr = doc.parseResult.value.machines[0]!.rulesets[0]!.arms[0]!.result!
  expect(isCallOrPathValue(expr) && resolvePatternBinding(expr, "ctx")?.name).toBe("ctx")
  const bad = rule("0").replace("_ => 0", "(ctx.t is Option.Some(x)) and x + 1 > 2 => 1 _ => 0")
  expect((await diagnostics(bad)).map((d) => d.code)).toContain("pattern-binding-out-of-scope")
})

test("division stays inside value slots beside action separators and comments", async () => {
  const model = `machine Route {
    context { x: number = 1 a: number = 3 b: number = 2 }
    events { GO MOVE ROUTE }
    guards { ok(n: number) }
    actions { log audit(n: number) }
    ruleset decide -> number { _ => ctx.a }
    initial A
    state A {
      on GO [guard ok(1 / 2)] -> S(ctx.a /* split */ / ctx.b) / log
      on MOVE assign { x = ctx.a / ctx.b } / log
      on ROUTE -> match decide {
        _ where ctx.a / ctx.b > 0 => S(ctx.a / ctx.b) / log, audit(ctx.a / ctx.b)
        _ => S(ctx.a // ignore / log
        )
      }
    }
    state S(n: number) { on GO -> A }
  }`
  const doc = await parse(model, { validation: true })
  expect(doc.diagnostics).toEqual([])
  const ratio = { op: "/", left: { path: "ctx.a" }, right: { path: "ctx.b" } }
  const log = { action: { $refText: "log" } }
  expect(doc.parseResult.value.machines[0]!.states[0]).toMatchObject({
    transitions: [
      { body: { guard: { args: [{ op: "/" }] }, targetArgs: [ratio], actions: [log] } },
      { body: { assignments: [{ value: ratio }], actions: [log] } },
      {
        body: {
          arms: [
            {
              whereClause: { subject: ratio },
              targetArgs: [ratio],
              actions: [log, { args: [ratio] }],
            },
            { targetArgs: [{ path: "ctx.a" }], actions: [] },
          ],
        },
      },
    ],
  })
  for (const invalid of [
    model.replace("ok(1 / 2)", "1 / 2"),
    model.replace("/ log, audit", "/ log / audit"),
    model.replace("match decide", "match ctx.a / ctx.b"),
  ])
    expect((await parse(invalid)).parseResult.parserErrors.length).toBeGreaterThan(0)
})

test("the arithmetic validator reaches plain host slots without special machine features", async () => {
  const model = `machine Probe {
    context { x: number = 2 b: boolean = true }
    events { NEXT }
    actions { save(value: number) }
    guards { ok(value: number) }
    actors { run(value: number): Promise<number> }
    initial A
    state A {
      entry save(4 / 2)
      on NEXT [guard ok(4 / 2)] -> B / save(4 / 2)
      invoke run(4 / 2) { onDone -> B / save(event.output / 2) }
    }
    final B
  }`
  expect(await diagnostics(model)).toEqual([])
  const bad = await diagnostics(model.replaceAll(" / 2", " / ctx.b"))
  expect(bad.filter((d) => d.code === "numeric-operand").map((d) => d.text)).toEqual(
    Array(5).fill("ctx.b"),
  )
})

test("arithmetic preserves fact ordering, cycles and required reads from event variants", async () => {
  const model = `machine M {
    events { GO(n: number) RESET }
    facts(event: GO | RESET) { a = -(facts.b + 3) b = event.n }
    ruleset r(event: GO | RESET) -> number { _ => 1 + (event.n / 2) }
  }`
  const bad = await diagnostics(model)
  expect(bad.filter((d) => d.code === "missing-event-field").map((d) => d.text)).toContain(
    "event.n",
  )
  expect(await diagnostics(model.replace("b = event.n", "b = -facts.a"))).toContainEqual(
    expect.objectContaining({ severity: 1, message: expect.stringContaining("Cyclic dependency") }),
  )
  expect(
    await diagnostics(model.replace("b = event.n", "b = 2 * facts.noSuchField")),
  ).toContainEqual(
    expect.objectContaining({ severity: 1, message: expect.stringContaining("Unknown fact") }),
  )
})

test("a grouped pattern binding named facts shadows immutable constants", async () => {
  const model = `machine M {
    events { GO(reply: Option<{z: number}>) }
    facts { z = 0 }
    ruleset r(event: GO) -> number { (event.reply is Option.Some(facts)) => 2 / facts.z _ => 0 }
  }`
  expect(await diagnostics(model)).toEqual([])
})

test("guard diagnostics follow only definite numeric reads through conditions and eager facts", async () => {
  const reads = async (condition: string, prelude = "") => {
    const model = `machine M {
      context { flag: boolean = false limit: number = 0 }
      events { GO(n: number) EMPTY }
      ${prelude}
      ruleset ok(event: GO | EMPTY) -> boolean { ${condition} => true _ => false }
      initial A state A { on EMPTY [ruleset ok(event)] -> B } final B
    }`
    const issues = await diagnostics(model)
    expect(
      issues.filter((d) => d.severity === 1 && d.code !== "missing-guard-event-field"),
    ).toEqual([])
    return issues.filter((d) => d.code === "missing-guard-event-field").map((d) => d.text)
  }
  for (const condition of [
    "event.n + 1 > 0",
    "(event.n) > 0",
    "1 == ((event.n))",
    "Option.Some((event.n)) is Option.Some(_)",
    "ctx.limit == (event.n / 2)",
    'event.type is "EMPTY" where -event.n < 1',
    "false or event.n + 1 > 0",
    "true and event.n - 2 < 0",
  ])
    expect(await reads(condition), condition).toEqual(["ok"])
  expect(await reads("facts.hit", "facts(event: GO | EMPTY) { hit = event.n + 1 > 0 }")).toEqual([
    "ok",
  ])
  expect(
    await reads(
      "facts.hit",
      'facts(event: GO | EMPTY) { hit = event.type == "GO" and event.n + 1 > 0 }',
    ),
  ).toEqual([])
  for (const condition of [
    "(event.n > 0)",
    "true or (event.n) > 0",
    'event.type == "GO" and event.n + 1 > 0',
    'event.type == "EMPTY" or -event.n > 1',
    'event.type is "GO" where -event.n < 1',
    "ctx.flag and event.n + 1 > 1",
    "ctx.flag => true | event.n / 2 > 0",
  ])
    expect(await reads(condition), condition).toEqual([])
})

test("portable rule paths cannot bypass protected keys inside arithmetic", async () => {
  for (const key of ["prototype", "constructor", "__proto__"]) {
    const model = `machine M {
      events { GO(rec: { ${key}: number }) }
      ruleset r(event: GO) -> number { _ => event.rec.${key} + 1 }
    }`
    expect(await diagnostics(model)).toContainEqual(
      expect.objectContaining({
        severity: 1,
        code: "protected-rule-path",
        text: "event.rec." + key,
      }),
    )
    expect(
      await diagnostics(
        model.replace(`_ => event.rec.${key} + 1`, `event.rec is { ${key} } => ${key} + 1 _ => 0`),
      ),
    ).toEqual([])
  }
})
