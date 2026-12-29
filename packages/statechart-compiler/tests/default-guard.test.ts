import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { outlineStatechartSource, validateStatechartSource } from "../src/browser.js"
import {
  compileModuleIR,
  createStatechartServices,
  generateImplStub,
  type Model,
} from "../src/index.js"

const source = (guards: string, leaf = "guard online") => `machine Quota {
  events { GO(amount: number) }
  context { limit: number = 5 }
  predicate positive(n: number) { n > 0 }
  facts { enabled = ctx.limit > 0 }
  ruleset policy -> boolean { _ => facts.enabled }
  guards { online ${guards} }
  initial Waiting
  state Waiting { on GO [${leaf}] -> Done }
  final Done
}`

async function errors(text: string) {
  return (await validateStatechartSource(text)).diagnostics.filter((d) => d.severity === "error")
}

test("default bodies bind only to the preceding signature, even on contextual names", async () => {
  const text = source(
    "guard { true } fails /* here */ { ctx.limit > 0 } requires { not false } first " +
      "free(n: number) { positive(n) and n <= ctx.limit } last",
    "guard guard and guard free(event.amount)",
  )
  const outline = await outlineStatechartSource(text)
  expect(outline.diagnostics).toEqual([])
  const [machine] = outline.machines
  expect(machine?.guards).toEqual(["online", "guard", "fails", "requires", "first", "free", "last"])
  expect(machine?.predicates.map((p) => p.name)).toEqual(["positive"])
  expect(
    machine?.contracts?.slots.filter((s) => s.kind === "guard" && s.optional).map((s) => s.name),
  ).toEqual(["guard", "fails", "requires", "free"])
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const {
    parseResult: { value },
  } = await parse(text, { validation: true })
  const slots = compileModuleIR(value).machines[0]!.slots
  expect(slots[0]).not.toHaveProperty("defaultBody")
  expect(slots[5]).toMatchObject({ kind: "guard", name: "free", defaultBody: { kind: "and" } })
  const stub = generateImplStub(value.machines[0]!)
  expect(stub).toContain("Implement guards.online")
  expect(stub).toContain("Implement guards.last")
  expect(stub).not.toMatch(/Implement guards\.(guard|free|fails|requires)/)
})

test.each([
  ["bad { ctx.limit }", "guard-default-boolean"],
  ["bad { not 1 }", "guard-default-boolean"],
  ["bad(x: unknown) { true and x }", "guard-default-boolean"],
  ["bad { ctx.limit == false }", "incompatible-comparison"],
  ["bad { event.amount > 0 }", "guard-default-capture"],
  ["bad { input.open }", "guard-default-capture"],
  ["bad { facts.enabled }", "guard-default-capture"],
  ["bad { positive(event.amount) }", "guard-default-capture"],
  ["bad { online() }", "guard-default-call"],
  ["bad { policy() }", "guard-default-call"],
  ["bad { bad() }", "guard-default-call"],
  ["a { false and b() } b { a() }", "guard-default-call"],
  ["bad { toBe(ctx.limit, 5) }", "builtin-guard-position"],
  ["bad { positive(true) }", "predicate-argument-type"],
  ["bad(x: number, x: number) { true }", "duplicate-guard-parameter"],
  ["bad { ctx.unknown > 1 }", "unknown-guard-field"],
])("checks unused and short-circuited defaults: %s", async (decl, code) => {
  const diagnostics = await errors(source(decl))
  expect(diagnostics.map((d) => d.code)).toContain(code)
  if (code === "guard-default-capture") expect(diagnostics).toHaveLength(1)
})

test("default parameters are lexical, including root aliases and local shadowing", async () => {
  const text = source(
    "local(event: { amount: number }, ctx: boolean, input: boolean) { ctx and input and positive(event.amount) } " +
      "matches(v: Option<boolean>, flag: number) { v is Option.Some(flag) where flag }",
  )
  expect(await errors(text)).toEqual([])
})

test("a guard can read ctx only if the machine declares context fields", async () => {
  for (const context of ["", "context {}"]) {
    const diagnostics = await errors(`machine M { ${context} guards { ok { ctx.x } } }`)
    expect(diagnostics).toMatchObject([
      { code: "guard-default-context", message: expect.stringContaining("no context fields") },
    ])
  }
})

test("standalone defaulted calls check argument types without tightening unrelated legacy slots", async () => {
  const decl = "free(n: number) { n > 0 } legacy(n: number)"
  expect(await errors(source(decl, "guard free(true)"))).toMatchObject([
    { code: "guard-argument-type" },
  ])
  expect(await errors(source(decl, "guard legacy(true)"))).toEqual([])
  expect(await errors(source(decl, "free(2)"))).toMatchObject([{ code: "explicit-host-guard" }])
})

test("a built-in used only inside a guard body does not switch on machine-wide checks", async () => {
  const legacy = "legacy(n: number)"
  const body = "free(n: number) { Option.Some(n) is Option.Some(x) where x > 0 }"
  const call = "guard legacy(true)"
  expect(await errors(source(legacy, call))).toEqual([])
  expect(await errors(source(`${legacy} ${body}`, call))).toEqual([])
  expect(await errors(source(`${legacy} ${body}`, "guard free(true)"))).toMatchObject([
    { code: "guard-argument-type" },
  ])
  // Existing parameter types must still participate in the legacy policy.
  expect(await errors(source(`${legacy} other(v: Option<number>) { true }`, call))).toMatchObject([
    { message: expect.stringContaining("not assignable") },
  ])
})

test("no implicit invocation, new empty parameter list or silent missing body", async () => {
  for (const decl of [
    "bad { online }",
    "bad() { true }",
    "bad {}",
    "bad { guard online }",
    "bad { context.limit > 0 }",
  ]) {
    expect((await errors(source(decl))).length, decl).toBeGreaterThan(0)
  }
})
