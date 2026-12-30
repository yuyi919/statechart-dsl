import { expect, test } from "vite-plus/test"
import { loadLiveRules, validateStatechartSource } from "../src/browser.js"

const checkout = `type Receipt = string | null
type Order = { id: string, amount: number }
type PaymentReply = Promise<{ code: string }>
newtype Note = Receipt
machine Checkout {
  input { order: Order }
  output: Receipt
  context { id: string = input.order.id receipt: Receipt = null amount: number = 0 }
  actors { pay: PaymentReply }
  actions { audit(note: Note) }
  initial paying
  state paying {
    invoke pay {
      onDone -> paid assign { receipt = event.output.code } / audit(Note(event.output.code))
      onError -> failed assign { receipt = null }
    }
  }
  final paid output ctx.receipt
  final failed output null
}`

function location(source: string, fragment: string, token: string, start = 0) {
  const offset = source.indexOf(fragment, start) + fragment.lastIndexOf(token)
  expect(source.slice(offset, offset + token.length)).toBe(token)
  const lines = source.slice(0, offset).split("\n")
  const column = lines.at(-1)!.length + 1
  return { line: lines.length, column, endLine: lines.length, endColumn: column + token.length }
}

test("browser validation and live rules agree on nested reads of an assigned field", async () => {
  expect((await validateStatechartSource(checkout)).diagnostics).toEqual([])
  const source = checkout.replace("Note(event.output.code)", "Note(ctx.receipt)")
  const result = await validateStatechartSource(source)
  expect(result.ok).toBe(true)
  expect(result.diagnostics).toEqual([
    {
      code: "action-reads-old-value",
      severity: "warning",
      message: expect.stringMatching(/ctx\.receipt.*old.*event\.output.*entry/i),
      ...location(source, "Note(ctx.receipt)", "ctx.receipt"),
    },
  ])
  const live = await loadLiveRules(source)
  expect(live.ok).toBe(true)
  expect(live.diagnostics).toEqual(result.diagnostics)
})

test.each([
  ["input.order.id", "input.order.missing", "input.order.missing"],
  ["input.order.id", "input.order.amount", "input.order.amount"],
  ["order: Order", "order: Order order: string", "order"],
  ["receipt = event.output.code", "unknownField = event.output.code", "unknownField"],
  ["receipt = event.output.code", "receipt = null, receipt = null", "receipt"],
  ["receipt = event.output.code", "amount = event.output.code", "event.output.code"],
  ["receipt = event.output.code", "receipt = event.output.bad", "event.output.bad"],
  ["receipt = event.output.code", "receipt = event.error", "event.error"],
  ["receipt = null", "receipt = event.output", "event.output"],
  ["receipt = null", "receipt = input.order.id", "input.order.id"],
  ["Note(event.output.code)", "Note(input.order.id)", "input.order.id"],
  ["ctx.receipt", "ctx.bad", "ctx.bad"],
  ["ctx.receipt", "ctx.amount", "ctx.amount"],
  ["ctx.receipt", "input.order.id", "input.order.id"],
  ["final failed output null", "final failed", "failed"],
] as const)("points to %s replaced by %s", async (before, after, token) => {
  const source = checkout.replace(before, after)
  const report = await validateStatechartSource(source)
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({
      severity: "error",
      ...location(source, after, token, checkout.indexOf(before)),
    }),
  )
})

test.each([
  "initial a final a output 1",
  "output: string initial a state a { after 1s -> a }",
  'output: string initial a state a { initial b final b output 1 } final c output "ok"',
])("requires output declarations and matching top-level finals in %s", async (body) => {
  const report = await validateStatechartSource(`machine M { ${body} }`)
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({ severity: "error", message: expect.stringMatching(/output/i) }),
  )
})

const swap = `data Decision { Save(id: number) }
machine Swap {
  events { GO(output: number) PICK }
  context { input: number = 1 other: number = 2 }
  actions { audit(n: number) }
  ruleset pick -> Decision { _ => Decision.Save(ctx.other) }
  initial ready
  state ready {
    entry audit(ctx.input)
    on GO -> ready assign { input = ctx.other, other = ctx.input } / audit(event.output)
    after 1s -> ready assign { input = ctx.input } / audit(ctx.other)
    on PICK -> match pick { Decision.Save(n) => ready assign { input = n } / audit(n) }
  }
}`

test("self reads, swaps and matched bindings need no warning", async () => {
  expect((await validateStatechartSource(swap)).diagnostics).toEqual([])
})

test.each([
  ["other = ctx.input", "other = event.output", "audit(event.output)", "audit(ctx.input)"],
  ["input = ctx.input", "input = 3", "audit(ctx.other)", "audit(ctx.input)"],
  ["input = n", "input = n", "audit(n)", "audit(ctx.input)"],
])("checks only actions on the same transition as %s", async (from, to, action, changed) => {
  const source = swap.replace(from, to).replace(action, changed)
  expect((await validateStatechartSource(source)).diagnostics).toEqual([
    expect.objectContaining({
      severity: "warning",
      ...location(source, to + " } / " + changed, "ctx.input"),
    }),
  ])
})

test.each([
  ["input = n", "input = missing"],
  ["input = n", "input = event.output"],
  ["input = n", "input = n.field"],
  ["input = ctx.input", "input = event.output"],
  ["input = ctx.other", "input = ctx.unknown"],
  ["input = ctx.other", "input = facts.missing"],
  ["input = ctx.other", "input = true"],
  ["input = ctx.other", 'input = "bad"'],
  ["input = ctx.other", "input = null"],
  ["input = ctx.other", "input = Decision.Save(ctx.other)"],
  ["input = ctx.other", "input = event.missing"],
])("rejects out-of-scope or incompatible %s changed to %s", async (from, to) => {
  const source = swap.replace(from, to)
  const report = await validateStatechartSource(source)
  expect(report.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", ...location(source, to, to.split(" = ")[1]!) }),
  ])
})

test("validates structural values, optional paths and nested constructor arguments", async () => {
  const source = `type Order = { id: string, item?: { code: number } }
 newtype Id = string
 machine M {
   input { order: Order }
   output: { id: Id, code: number | undefined }
   context { id: Id = Id(input.order.id) code: number | undefined = input.order.item.code }
   initial done
   final done output ctx
 }`
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  for (const bad of [
    source.replace("Id(input.order.id)", "Id(input.order)"),
    source.replace(
      "context { id: Id = Id(input.order.id)",
      "context { id: string = input.order.id",
    ),
    source.replace("code: number | undefined =", "code: number ="),
    source.replace("output: { id: Id", "output: { name: Id"),
  ]) {
    expect((await validateStatechartSource(bad)).diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        message: expect.stringContaining("not assignable"),
      }),
    ])
  }
})

test("keeps input, output and assign available as ordinary names and match bindings", async () => {
  const source = swap
    .replace(
      "Decision.Save(n) => ready assign { input = n } / audit(n)",
      "Decision.Save(input) => ready assign { input = input } / audit(input)",
    )
    .replaceAll("audit", "assign")
    .replaceAll("ready", "output")
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
})

test("input paths are scoped to initialization unless a pattern binds input", async () => {
  const source = `data Payload { Event(info: { value: number }) }
  machine Bound {
    events { GO(payload: Payload) }
    actions { audit(n: number) }
    context { count: number = 0 }
    ruleset numberOf(event: GO) -> number {
      event.payload is Payload.Event(input) if input.value > 0 => input.value
      _ => 0
    }
    ruleset pick(event: GO) -> Payload { _ => event.payload }
    initial idle
    state idle {
      on GO -> match pick(event) {
        Payload.Event(input) => idle assign { count = input.value } / audit(input.value)
      }
    }
  }`
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  for (const bad of [
    source.replace("count: number = 0", "count: number = input.value"),
    source.replace("_ => 0", "_ => input.value"),
  ]) {
    expect((await validateStatechartSource(bad)).diagnostics).toEqual([
      expect.objectContaining({ severity: "error", message: expect.stringMatching(/input/) }),
    ])
  }
})

test("accepts error as unknown and checks both sides of a nullable union", async () => {
  const source = checkout
    .replace("amount: number = 0", "failure: unknown = null")
    .replace("receipt = null", "failure = event.error")
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  for (const invalid of [
    source.replace("failure: unknown", "failure: string | null"),
    source
      .replace("output: Receipt", "output: string")
      .replace("final failed output null", 'final failed output "failed"'),
  ]) {
    expect((await validateStatechartSource(invalid)).diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        message: expect.stringContaining("not assignable"),
      }),
    ])
  }
})

test.each([
  ["ReadonlyArray<string>", "string[]", false],
  ["string[]", "ReadonlyArray<string>", true],
  ["{ id: string }", "{ name?: string }", false],
  ["{ id: string, name: string }", "{ name?: string }", true],
  ["{ id?: string }", "{ id: string | undefined }", false],
  ["boolean", "true | false", true],
] as const)("checks input %s against %s", async (from, to, valid) => {
  const source = `machine M { input { x: ${from} } context { value: ${to} = input.x } }`
  const result = await validateStatechartSource(source)
  expect(result.diagnostics).toEqual(
    valid
      ? []
      : [expect.objectContaining({ severity: "error", ...location(source, "input.x", "input.x") })],
  )
})

test.each(["event.type", "ctx.name", "123"])(
  "checks context initialization without input for %s",
  async (value) => {
    const source = `machine M { output: string context { name: string = ${value} } initial done final done output ctx.name }`
    expect((await validateStatechartSource(source)).diagnostics).toEqual([
      expect.objectContaining({ severity: "error", ...location(source, "= " + value, value) }),
    ])
  },
)

test("a type alias called input cannot make machine input available to actions", async () => {
  const source =
    "type input = string\n" + checkout.replace("Note(event.output.code)", "Note(input.order.id)")
  expect((await validateStatechartSource(source)).diagnostics).toEqual([
    expect.objectContaining({
      severity: "error",
      ...location(source, "Note(input.order.id)", "input.order.id"),
    }),
  ])
})

test("an unknown input type reports only the misspelled type", async () => {
  const source = "machine M { input { x: strng } context { value: string = input.x } }"
  expect((await validateStatechartSource(source)).diagnostics).toEqual([
    expect.objectContaining({ severity: "error", ...location(source, "strng", "strng") }),
  ])
})

test("assign-only machines also check initializers and report an out-of-scope event once", async () => {
  const source = swap.replace("other: number = 2", "other: number = event.output")
  expect((await validateStatechartSource(source)).diagnostics).toEqual([
    expect.objectContaining({
      severity: "error",
      ...location(source, "= event.output", "event.output"),
    }),
  ])
})

test.each([
  "invoke",
  "invoke pay { onDone ->",
  "on",
  "on GO ->",
  "on GO -> match",
  "on GO -> match pick { _ =>",
  "after 1s ->",
  "after 1s -> ready assign { input =",
])("reports incomplete transitions without validation exceptions at %s", async (partial) => {
  const source =
    swap.slice(0, swap.indexOf("on GO")).replace("events {", "actors { pay: string } events {") +
    partial
  const report = await validateStatechartSource(source)
  expect(report.ok).toBe(false)
  expect(report.diagnostics.map((d) => d.message).join("\n")).not.toContain(
    "An error occurred during validation",
  )
})
