import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

function forward(event: string, arg: string, target = "string") {
  return `type Row = { memo?: string }
  machine Forward {
    events { A(row: { memo: string }) B C(row: Row) }
    actions { show(memo: ${target}) }
    facts(event: A | B | C) { label = facts.copy.memo copy = event.row wrapped = Option.Some(facts.label) }
    ruleset take -> boolean { _ => true }
    initial Start
    state Start { on ${event} -> match take { _ => Done / show(${arg}) } }
    final Done
  }`
}

test.each(["facts.label", "facts.copy.memo", "facts.wrapped.value"])(
  "a concrete event removes only the missing event alternative in %s",
  async (arg) => {
    expect((await validateStatechartSource(forward("A", arg))).diagnostics).toEqual([])
    for (const event of ["B", "C"]) {
      const model = forward(event, arg)
      const { diagnostics } = await validateStatechartSource(model)
      expect(diagnostics).toMatchObject([
        { severity: "error", message: expect.stringMatching(/undefined/) },
      ])
      const d = diagnostics[0]!
      expect(model.split("\n")[d.line - 1]!.slice(d.column - 1, d.endColumn - 1)).toEqual(arg)
      expect(
        (await validateStatechartSource(forward(event, arg, "string | undefined"))).diagnostics,
      ).toEqual([])
    }
  },
)

test("specializing a fact also specializes the inferred payload of a builtin", async () => {
  const read = (event: string) =>
    validateStatechartSource(forward(event, "facts.wrapped", "Option<string>"))
  expect((await read("A")).diagnostics).toEqual([])
  for (const event of ["B", "C"])
    expect((await read(event)).diagnostics).toMatchObject([
      { severity: "error", message: expect.stringContaining("facts.wrapped") },
    ])
})

test("only a positive check before the constructor protects the captured value", async () => {
  const machine = (expr: string) => `newtype Label = string
    machine Forward {
      events { GO(row: { memo?: string }) }
      facts(event: GO) { label = event.row.memo valid = ${expr} }
      ruleset take(event: GO) -> boolean { _ => facts.valid }
    }`
  const make = "Label(facts.label) is Label(_)"
  const proof = "facts.label is string"
  expect((await validateStatechartSource(machine(`${proof} and ${make}`))).diagnostics).toEqual([])
  for (const expr of [
    make,
    `${make} and ${proof}`,
    `${proof} or ${make}`,
    `not (${proof}) and ${make}`,
  ]) {
    expect((await validateStatechartSource(machine(expr))).diagnostics).toMatchObject([
      { severity: "error", message: expect.stringContaining("facts.label") },
    ])
  }
})

test("an ordinary handler cannot consume a field missing on its trigger", async () => {
  const source = `machine M {
    events { A(n: number) B }
    actions { show(n: number) }
    initial Ready
    state Ready { on B -> Done / show(event.n) }
    final Done
  }`
  expect((await validateStatechartSource(source)).diagnostics).toMatchObject([
    { severity: "error", message: expect.stringContaining("event.n") },
  ])
})
