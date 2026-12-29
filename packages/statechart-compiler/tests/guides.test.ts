import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect, test } from "vite-plus/test"
import { createActor, type AnyActorLogic } from "xstate"
import { StatechartMcpServer } from "../src/mcp/server.js"
import { validateStatechartSource } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

async function guide(format: "system-prompt" | "full-manual", file: string) {
  const result = await new StatechartMcpServer().callTool("get_sc_syntax_guide", { format })
  const text = result.content[0]!.text
  expect(text).toBe(readFileSync(resolve(import.meta.dirname, "..", file), "utf8"))
  expect(text).toContain("`E = never`")
  expect(text).toContain("`fails unknown`")
  expect(text).toContain("`-> T fails E`")
  expect(text).toContain("`actions { log } actions { fails } actions { Declined }`")
  expect(text).toContain("`Array<string>`")
  expect(text).toContain("`onDone -> match event.output`")
  expect(text).toContain("[ruleset needsReview(event)]")
  expect(text).toContain("[guard canRetry and !guard isLocked]")
  expect(text).toContain("predicate strong(n: number)")
  expect(text).toContain("[toBe(event.ready, true)]")
  return Array.from(text.matchAll(/^\s*`{3}sc\n([\s\S]*?)^\s*`{3}/gm), (match) => match[1])
}
async function checkExample(source: string, file: string, factory: string) {
  const example = readFileSync(
    resolve(import.meta.dirname, "../../../examples/models/features", file),
    "utf8",
  )
  expect(source.trim()).toBe(example.trim())
  const result = await validateStatechartSource(source)
  expect(result.diagnostics).toEqual([])
  expect(await compileFixture(source)).toHaveProperty(factory, expect.any(Function))
}

async function checkChildExample(source: string) {
  const example = readFileSync(
    resolve(import.meta.dirname, "../../../examples/models/features/child/child-checkout.sc"),
    "utf8",
  )
  expect(source.trim()).toBe(example.trim())
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  await expect(compileFixture(source)).rejects.toThrow(/Checkout.*PaymentFlow.*emit-pkg/)
}

async function valid(source: string) {
  const result = await validateStatechartSource(source)
  expect(result.errorCount, source + JSON.stringify(result.diagnostics)).toBe(0)
}

test("MCP system prompt sections compose into a working machine", async () => {
  const parts = await guide("system-prompt", "prompts/statechart-system-prompt.md")
  expect(parts).toHaveLength(15)
  const [
    types,
    sections,
    facts,
    sum,
    state,
    nested,
    payment,
    status,
    routing,
    child,
    editor,
    notice,
    routeResult,
    check,
    order,
  ] = parts
  const standalone = readFileSync(
    resolve(import.meta.dirname, "../../../skills/stateclause/examples/route-result.sc"),
    "utf8",
  )
  expect(routeResult!.trim()).toBe(standalone.trim())
  expect(await compileFixture(routeResult!)).toHaveProperty(
    "implementRouteResult",
    expect.any(Function),
  )
  await checkExample(order!, "order-check.sc", "implementOrderCheck")
  await checkExample(check!, "payment-check.sc", "implementPaymentCheck")
  await checkChildExample(child!)
  await checkExample(notice!, "receipt-notice.sc", "implementReceiptNotice")
  await checkExample(editor!, "document-editor.sc", "implementDocumentEditor")
  await checkExample(payment!, "payment-receipt.sc", "implementPaymentReceipt")
  await checkExample(routing!, "payment-routing.sc", "implementPaymentRouting")
  await checkExample(status!, "payment-status.sc", "implementPaymentStatus")
  await valid(`${types} machine Agent { ${sections} ${facts} ${sum}
 ruleset pickDecision -> Decision { | _ => Decision.Approve }
 initial idle ${state} final done final review final rejected }`)
  await valid(`machine Nested { initial parent ${nested} }`)
})

test("MCP manual complete program and contextual fragments validate", async () => {
  const parts = await guide("full-manual", "../../docs/DSL-SYNTAX.md")
  expect(parts).toHaveLength(19)
  const [
    full,
    strategyNames,
    payment,
    status,
    facts,
    counts,
    arm,
    signals,
    match,
    parallel,
    expense,
    refund,
    stock,
    routing,
    child,
    editor,
    notice,
    check,
    order,
  ] = parts
  await checkExample(expense!, "expense-review.sc", "implementExpenseReview")
  await checkExample(refund!, "guard-defaults.sc", "implementRefundDesk")
  await checkExample(stock!, "stock-reservation.sc", "implementStockReservation")
  await checkExample(order!, "order-check.sc", "implementOrderCheck")
  await checkExample(check!, "payment-check.sc", "implementPaymentCheck")
  await checkChildExample(child!)
  await checkExample(notice!, "receipt-notice.sc", "implementReceiptNotice")
  await checkExample(editor!, "document-editor.sc", "implementDocumentEditor")
  await checkExample(payment!, "payment-receipt.sc", "implementPaymentReceipt")
  await checkExample(routing!, "payment-routing.sc", "implementPaymentRouting")
  await checkExample(status!, "payment-status.sc", "implementPaymentStatus")
  await valid(full!)
  await valid(strategyNames!)
  for (const type of ["string[]", "Array<string>", "ReadonlyArray<string>"]) {
    const source = full!.replace("collect -> string[]", `collect -> ${type}`)
    const rules = await compileFixture<{ evalRule_moodTags(input: unknown): string[] }>(
      source,
      "rules",
    )
    const context = { trust: 50 }
    const event = { type: "MSG", kind: "insult", intensity: 80 }
    expect(rules.evalRule_moodTags({ context, event })).toEqual(["hurt"])
    expect(rules.evalRule_moodTags({ context, event: { type: "RESET" } })).toEqual(["neutral"])
  }
  await valid(`machine Counts { events { A(n: number) B } ${counts} }`)
  const rules = await compileFixture<{
    evalRule_count(input: unknown): number
    evalRule_equivalent(input: unknown): number
  }>(signals!, "rules")
  for (const score of [69, 70]) {
    for (const repeat of [true, false]) {
      const input = { context: {}, event: { type: "REPORT", score, repeat } }
      expect(rules.evalRule_count(input)).toBe(Number(score >= 70) + Number(repeat))
      expect(rules.evalRule_count(input)).toBe(rules.evalRule_equivalent(input))
    }
  }
  await valid(`data Tone { Harsh(level:number) }
 machine Check { events { MSG(kind:string,intensity:number) } context { tone:Tone trust:number }
 ${facts} ruleset severity(event: MSG) strategy max -> number { ${arm} } }`)
  await valid(
    `${full!.split("initial idle")[0]} initial idle state idle { ${match} } final warm final defensive }`,
  )
  await valid(`machine Call { events { UNMUTE MUTE CLOSE } initial Session ${parallel} }`)
})

test.each(["ruleset score -> number { | _ => 0 }", "initial parent state parent { final child }"])(
  "initial is optional where allowed: %s",
  async (body) => valid(`machine M { ${body} }`),
)

test.each([
  "final alone",
  "initial parent state parent { final a final b }",
  "initial p parallel p { region r { final a } }",
])("missing required initial: %s", async (body) => {
  const result = await validateStatechartSource(`machine M { ${body} }`)
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ severity: "error", message: expect.stringContaining("'initial'") }),
  )
})

test("semicolon after initial is invalid", async () => {
  expect(
    (
      await validateStatechartSource(
        "machine M { initial parent state parent { initial child; final child } }",
      )
    ).errorCount,
  ).toBeGreaterThan(0)
})

test("ParcelLocker reuses a predicate and skips the host guard for ineligible parcels", async () => {
  const source = readFileSync(
    resolve(import.meta.dirname, "../../../examples/models/features/parcel-locker.sc"),
    "utf8",
  )
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  const { implementParcelLocker } = await compileFixture<{
    implementParcelLocker: (impl: {
      guards: { available(locker: string): boolean }
    }) => AnyActorLogic
  }>(source)
  const calls: string[] = []
  const logic = implementParcelLocker({
    guards: {
      available(locker) {
        calls.push(locker)
        return locker === "A1"
      },
    },
  })
  function deposit(sealed: boolean, width: number, height: number, locker = "A1") {
    const actor = createActor(logic).start()
    actor.send({ type: "DEPOSIT", sealed, width, height, locker })
    const snapshot = actor.getSnapshot()
    expect(snapshot.status).toBe("done")
    return snapshot.value
  }

  expect(deposit(false, 30, 40)).toBe("Rejected")
  expect(deposit(true, 0, 40)).toBe("Rejected")
  expect(deposit(true, 30, 61)).toBe("Rejected")
  expect(calls).toEqual([])
  expect(deposit(true, 30, 40, "B2")).toBe("Rejected")
  expect(deposit(true, 60, 60)).toBe("Stored")
  expect(calls).toEqual(["B2", "A1"])
})

test("the order guide routes discounts and preserves both business failures", async () => {
  const source = readFileSync(
    resolve(import.meta.dirname, "../../../examples/models/features/order-check.sc"),
    "utf8",
  )
  const { implementOrderCheck } = await compileFixture<{
    implementOrderCheck: (bindings: Record<string, never>) => AnyActorLogic
  }>(source)
  const logic = implementOrderCheck({})
  function run(member: boolean, amount: number, expired: boolean) {
    const actor = createActor(logic, { input: { member, amount, expired } }).start()
    const snapshot = actor.getSnapshot()
    expect(snapshot.status).toBe("done")
    return snapshot.output
  }
  expect(run(true, 500, false)).toEqual({ _adt: "Result", _tag: "Ok", value: 10 })
  expect(run(false, 500, false)).toEqual({ _adt: "Result", _tag: "Ok", value: 0 })
  expect(run(true, 501, false)).toEqual({
    _adt: "Result",
    _tag: "Err",
    error: { _tag: "PaymentDeclined", reason: "limit" },
  })
  expect(run(true, 501, true)).toEqual({ _adt: "Result", _tag: "Err", error: { _tag: "Timeout" } })
})
