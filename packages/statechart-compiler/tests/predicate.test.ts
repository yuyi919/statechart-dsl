import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

const machine = (decl: string, leaf = "guard guard(true)") => `
machine Test {
 context { ok: boolean = false }
 events { GO(ok: boolean) }
 guards { guard(ok: boolean) online }
 ${decl}
 initial S state S { on GO [${leaf}] -> Done } final Done
}`
async function issues(source: string) {
  return (await validateStatechartSource(source)).diagnostics.filter((d) => d.severity === "error")
}
test("contextual names, typed calls and explicit host leaves", async () => {
  expect(
    await issues(
      machine(
        `
    predicate guard(predicate: boolean) { predicate }
    predicate predicate(n: number | null) { n != null and guard(true) }
  `,
        "guard guard(true) and predicate(1) and guard online",
      ),
    ),
  ).toEqual([])
})

test.each([
  ["predicate p(x: number) { x }", "predicate-boolean"],
  ["predicate p(x: boolean) { x or 1 }", "predicate-boolean"],
  ["predicate p(x: unknown) { not x }", "predicate-boolean"],
  ["predicate p(x: boolean) { q(x) } predicate q(v: boolean) { p(v) }", "predicate-cycle"],
  ["predicate p(x: boolean) { p(x) }", "predicate-cycle"],
  ["predicate p(x: boolean, x: number) { true }", "duplicate-predicate-parameter"],
  ["predicate p(x: number) { true } predicate p(y: number) { false }", "duplicate-predicate"],
  ["newtype p = number predicate p(x: number) { true }", "predicate-constructor-conflict"],
  ["error p(x: number) predicate p(x: number) { true }", "predicate-constructor-conflict"],
  ["predicate p(x: number) { guard(x) }", "predicate-call-unavailable"],
  [
    "ruleset r -> boolean { _ => true } predicate p(x: number) { r(x) }",
    "predicate-call-unavailable",
  ],
  ["predicate p(x: number) { true } context { v: boolean = p(1) }", "static-predicate-call"],
])("rejects %s", async (decl, code) => {
  expect(await issues(machine(decl))).toContainEqual(expect.objectContaining({ code }))
})
test.each(["ctx", "event", "input", "facts"])("cannot capture %s", async (root) => {
  expect(await issues(machine(`predicate p(x: boolean) { ${root}.ok }`))).toContainEqual(
    expect.objectContaining({ code: "predicate-capture" }),
  )
})
test.each([
  "ctx.ok",
  "context.ok",
  "ctx.ok == true",
  "true",
  "p((ctx.ok == false))",
  "p()",
  "p(1)",
  "p(true,false)",
  "Option.Some(true)",
  "Option.isSome(ctx.ok)",
])("does not admit %s as a leaf", async (leaf) => {
  expect((await issues(machine("predicate p(v: boolean) { v }", leaf))).length).toBeGreaterThan(0)
})
test.each(["online", "guard(true)"])("pinpoints the old host call %s", async (leaf) => {
  const source = machine("", leaf)
  const error = (await issues(source)).find((d) => d.code === "explicit-host-guard")
  expect(error?.message).toContain("guard " + leaf.split("(")[0])
  const line = source.split("\n")[error!.line - 1]!
  expect(line.slice(error!.column - 1, error!.endColumn - 1)).toBe(leaf.split("(")[0])
})

test.each([
  "p() { true }",
  "p { true }",
  "p(x) { true }",
  "p(x: number) -> boolean { true }",
  "p(x: number) { context.ok }",
])("a predicate needs explicit inputs and no return annotation: %s", async (decl) => {
  expect((await issues(machine("predicate " + decl))).length).toBeGreaterThan(0)
})
test("a shadowed host cannot silently rebind a bare guard to a user predicate", async () => {
  const decl = "predicate guard(flag: boolean) { flag }"
  expect(await issues(machine(decl, "guard(true)"))).toContainEqual(
    expect.objectContaining({ code: "explicit-host-guard" }),
  )
  expect(await issues(machine(decl, "guard guard(true)"))).toEqual([])
  expect(await issues(machine(decl, "guard(true)").replace("guard(ok: boolean)", ""))).toEqual([])
})
test("boolean facts and predicates have distinct data flow and no caller narrowing", async () => {
  const src = `machine P {
      events { GO(n: number | null) }
      predicate present(x: number | null) { x is number }
      predicate positive(x: number) { x > 0 }
      initial S state S { on GO [present(event.n) and positive(event.n)] -> T } final T
  }`
  expect(await issues(src)).toContainEqual(
    expect.objectContaining({ code: "predicate-argument-type" }),
  )
  expect(await issues(src.replace("number | null) }", "number) }"))).toEqual([])
  const multi = machine(
    "predicate accept(b: boolean) { b } facts(event: GO | NEXT) { yes = accept(event.ok) }",
  ).replace("GO(ok: boolean)", "GO(ok: boolean) NEXT")
  expect(await issues(multi)).toContainEqual(
    expect.objectContaining({ code: "missing-fact-event-field" }),
  )
  expect(await issues(multi.replace("yes = ", 'yes = event.type == "GO" and '))).toEqual([])
})
test("qualified constructors and local pattern bindings are legal in a predicate", async () => {
  const source = machine(
    `data Box { B(n: number) }
    predicate valid(n: number) { Box.B(n) is Box.B(v) where v > 1 }
    predicate p(event: boolean) { event }`,
    "valid(4) and p(event.ok)",
  )
  expect(await issues(source)).toEqual([])
  expect(await issues(source.replace("where v > 1", "where v"))).toContainEqual(
    expect.objectContaining({ code: "predicate-boolean" }),
  )
})

test("only locally bound parameters can shadow an ambient value, even behind a short circuit", async () => {
  const valid = machine("predicate read(ctx: boolean) { ctx }", "read(ctx.ok)")
  expect(await issues(valid)).toEqual([])
  expect(await issues(machine("predicate p(x: boolean) { true or p(x) }"))).toContainEqual(
    expect.objectContaining({ code: "predicate-cycle" }),
  )
  expect(await issues(machine("predicate p(x: boolean) { false and event.ok }"))).toContainEqual(
    expect.objectContaining({ code: "predicate-capture" }),
  )
})

test("a guard argument must exist on every trigger sharing its transition", async () => {
  const src = machine("predicate read(b: boolean) { b }", "read(event.ok)")
    .replace("GO(ok: boolean)", "GO(ok: boolean) NEXT")
    .replace("on GO [", "on GO | NEXT [")
  expect(await issues(src)).toContainEqual(
    expect.objectContaining({ message: expect.stringContaining("event.ok") }),
  )
  expect(await issues(src.replace("NEXT }", "NEXT(ok: boolean) }"))).toEqual([])
})
