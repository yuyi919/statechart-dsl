import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem, URI } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { evalStatechartSource, validateStatechartSource } from "../src/browser.js"
import { createStatechartServices } from "../src/index.js"
import { compileDualFixture } from "./dual-fixture.js"

const code = "unknown-fact-field"
const basket = `type Row = { price: number }
machine Basket {
  input { row: Row }
  context { row: Row = input.row }
  facts { copy = ctx.row full = facts.copy.price > 0 }
  ruleset accept -> boolean { facts.full => true | _ => false }
  initial Done
  final Done
}`
const input = { context: { row: { price: 10 } } }

function cli(file: string, command: "validate" | "eval", status: number, ...args: string[]) {
  const main = join(import.meta.dirname, "../dist/cli/main.mjs")
  const run = spawnSync(
    process.execPath,
    ["--disallow-code-generation-from-strings", main, command, file, "--json", ...args],
    { encoding: "utf8", timeout: 15000 },
  )
  expect(run.status, run.stderr || run.stdout).toBe(status)
  return JSON.parse(run.stdout)
}

test("CLI, editor and live evaluator locate only the first unknown segment", async ({
  onTestFinished,
}) => {
  const source = basket.replace(".price >", ".prcie >")
  const dir = mkdtempSync(join(tmpdir(), "fact-field-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "basket.sc")
  writeFileSync(file, source)
  const parse = parseHelper(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source, { validation: true })
  expect(doc.diagnostics).toMatchObject([{ code, severity: 1 }])
  const d = doc.diagnostics![0]!
  expect(doc.textDocument.getText(d.range)).toBe("prcie")
  expect(d.message).toContain("facts.copy.prcie")
  const issue = {
    code,
    severity: "error",
    message: d.message,
    line: d.range.start.line + 1,
    column: d.range.start.character + 1,
    endLine: d.range.end.line + 1,
    endColumn: d.range.end.character + 1,
  }
  expect(cli(file, "validate", 1)).toMatchObject({ ok: false, files: [{ diagnostics: [issue] }] })
  // An extra host key must not be able to turn the invalid comparison into a match.
  const extra = { ...input, context: { row: { price: 10, prcie: 9 } } }
  const failure = {
    ok: false,
    diagnostics: [issue],
    results: {},
  }
  expect(cli(file, "eval", 1, "-i", JSON.stringify(extra))).toMatchObject(failure)
  expect(await evalStatechartSource(source, input)).toMatchObject(failure)
}, 35000)

test("incomplete paths, missing facts and protected keys keep their own diagnostics", async () => {
  for (const path of ["facts.copy.", "facts.missing.price", "facts.copy.constructor"]) {
    const source = basket.replace("facts.copy.price", path)
    const { diagnostics } = await validateStatechartSource(source)
    expect(diagnostics).toHaveLength(1)
    expect(diagnostics[0]!.code).not.toBe(code)
  }
})

const aliases = `type Row = { price: number, memo?: string, next?: Row }
  type Alias = Row
  newtype Amount = number
  machine Sales {
    events { BUY(row: Alias) EMPTY }
    facts(event: BUY | EMPTY) { item = facts.copy.next copy = event.row }
`

test.each([
  "facts(event: BUY | EMPTY) { bad = facts.copy. /* 💡 */ prcie.amount > 0 }",
  "facts(event: BUY | EMPTY) { bad = facts.item.next.prcie == 1 }",
  "facts(event: BUY | EMPTY) { bad = facts.item.prcie is number }",
  "facts(event: BUY | EMPTY) { bad = Amount(facts.item.prcie) }",
  "facts(event: BUY | EMPTY) { bad = facts.item.prcie forwarded = Amount(facts.bad) }",
  "ruleset price(event: BUY | EMPTY) -> number { _ => facts.item.prcie }",
  "ruleset price(event: BUY | EMPTY) -> number { _ => facts.item.prcie + 1 }",
  "ruleset take(event: BUY | EMPTY) -> boolean { 0 < facts.item.prcie => true | _ => false }",
  "ruleset take(event: BUY | EMPTY) -> boolean { event.type is string where facts.item.prcie > 0 => true | _ => false }",
  `ruleset take -> boolean { _ => true }
   actions { show(n: number) } initial Start
   state Start { on BUY -> match take { _ => Done / show(facts.item.prcie) } } final Done`,
  `facts(event: BUY | EMPTY) { bad = facts.copy.prcie }
   ruleset take -> boolean { _ => true }
   actions { show(n: number) } initial Start
   state Start { on BUY | EMPTY -> match take { _ => Done / show(facts.bad) } } final Done`,
  "facts(event: BUY | EMPTY) { boxed = Option.Some(facts.item) unpacked = facts.boxed.value bad = facts.unpacked.prcie }",
])("rejects the typo once through forward and optional aliases in %s", async (body) => {
  const source = aliases + body + " }"
  const { diagnostics } = await validateStatechartSource(source)
  expect(diagnostics).toMatchObject([{ code, severity: "error" }])
  const d = diagnostics[0]!
  expect(source.split("\n")[d.line - 1]!.slice(d.column - 1, d.endColumn - 1)).toBe("prcie")
})

test("rejecting a typo leaves independent eager and selected event reads checked", async () => {
  const { diagnostics } = await validateStatechartSource(
    aliases +
      `
    facts(event: BUY | EMPTY) { bad = facts.copy.prcie invalid = Amount(facts.bad) valid = Amount(facts.copy.price) }
    ruleset invalidPrice(event: BUY | EMPTY) -> number { _ => facts.bad }
    ruleset validPrice(event: BUY | EMPTY) -> number { _ => facts.copy.price }
  }`,
  )
  expect(diagnostics).toMatchObject([
    { code, severity: "error" },
    {
      code: "missing-fact-event-field",
      severity: "error",
      message: expect.stringContaining("event.row.price"),
    },
    {
      code: "missing-event-field",
      severity: "warning",
      message: expect.stringContaining("event.row.price"),
    },
  ])
})

test("a missing member must be absent from all known alternatives", async () => {
  const source = `type Price = { price: number, memo?: string }
  type Info = { note: string }
  machine M {
    events { BUY(row: Price | Info) REFUND(row: { cost: number }) EMPTY }
    facts(event: BUY | REFUND | EMPTY) { copy = event.row amount = facts.copy.price memo = facts.copy.memo
            note = facts.copy.note cost = facts.copy.cost }
    ruleset price(event: BUY | REFUND | EMPTY) -> number { facts.amount is number => facts.amount | _ => 0 }
  }`
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  const invalid = source.replace("copy.price", "copy.prcie")
  expect((await validateStatechartSource(invalid)).diagnostics).toMatchObject([{ code }])
})

test("only the selected rule result requires the declared event field", async () => {
  const source =
    aliases +
    `ruleset price(event: BUY | EMPTY) -> number { event.type == "BUY" => facts.copy.price | _ => 0 } }`
  for (const [event, value, ruleId] of [
    [{ type: "BUY", row: { price: 10 } }, 10, "price#0"],
    [{ type: "EMPTY" }, 0, "price#1"],
  ] as const) {
    expect(await evalStatechartSource(source, { context: {}, event })).toMatchObject({
      ok: true,
      diagnostics: [],
      results: { price: { value, matchedArms: [{ ruleId }] } },
    })
  }
})

test("unknown sources, index signatures and implicit ADT tags stay open to rule reads", async () => {
  const source = `type Row = { child: { price: number } }
  data Tag { Ready }
  machine M {
    events { GO(raw: unknown, obj: object, dyn: any, dict: Record<string, number>, maybe: Row | unknown) }
    facts(event: GO) {
      a = event.raw b = event.obj c = event.dyn d = event.dict
      e = event.maybe child = facts.e.child
      boxed = Option.Some(facts.child) unpacked = facts.boxed.value
      open = facts.a.key or facts.b.key or facts.c.key or facts.d.key > 0
      nested = facts.e.child.extra or facts.child.extra or facts.unpacked.extra
      item = Tag.Ready tag = facts.item._tag == "Ready" and facts.item._adt == "Tag"
    }
  }`
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
})

test("DayPhase checks the single-variant payload declared in the sibling types file", async () => {
  const read = (file: string) =>
    readFileSync(join(import.meta.dirname, "../../../examples/models/werewolf", file), "utf8")
  const source = read("day-phase.sc")
  const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
  const { LangiumDocuments, LangiumDocumentFactory } = shared.workspace
  LangiumDocuments.addDocument(
    LangiumDocumentFactory.fromString(read("types.sc"), URI.parse("file:///game/types.sc")),
  )
  const doc = await parseHelper(Statechart)(source.replace("facts.voted.s1", "facts.voted.s8"), {
    validation: true,
    documentUri: "file:///game/day-phase.sc",
  })
  expect(doc.diagnostics).toMatchObject([{ code, severity: 1 }])
  expect(doc.textDocument.getText(doc.diagnostics![0]!.range)).toBe("s8")
  const life = {
    _adt: "Life",
    _tag: "Slots",
    wolfA: 1,
    wolfB: 2,
    seer: 3,
    witch: 4,
    hunter: 5,
    villageA: 6,
    villageB: 7,
  }
  const box = {
    _adt: "BallotBox",
    _tag: "Tally",
    peak: 1,
    leader: 2,
    tied: false,
    voted: {
      _adt: "Voted",
      _tag: "Seats",
      s1: true,
      s2: false,
      s3: false,
      s4: false,
      s5: false,
      s6: false,
      s7: false,
    },
    counts: { _adt: "Counts", _tag: "Seats", s1: 0, s2: 1, s3: 0, s4: 0, s5: 0, s6: 0, s7: 0 },
  }
  expect(
    await evalStatechartSource(
      read("types.sc") + "\n" + source,
      {
        context: { life, box, by: 1, target: 2 },
      },
      { ruleset: "ballot" },
    ),
  ).toMatchObject({
    ok: true,
    facts: { duplicate: true },
    results: { ballot: { value: { _tag: "Invalid" }, matchedArms: [{ ruleId: "ballot#0" }] } },
  })
})

test("Basket keeps the accepted price and rule ID in CLI, live, Pure, Effect and rules", async ({
  onTestFinished,
}) => {
  const expected = {
    ok: true,
    facts: { full: true },
    results: { accept: { value: true, matchedArms: [{ ruleId: "accept#0" }] } },
  }
  expect(await evalStatechartSource(basket, input)).toMatchObject(expected)
  const dest = await compileDualFixture(
    basket,
    onTestFinished,
    `
    import assert from "node:assert/strict"
    import { rulesBasket as pure } from "./src/index.js"
    import { rulesBasket as effect } from "./src/effect.js"
    import { rulesBasket } from "./src/rules.js"
    for (const api of [pure, effect, rulesBasket]) {
      const t = api.evalRule_acceptWithTrace(${JSON.stringify(input)})
      assert.equal(t.value, true)
      assert.equal(t.facts.full, true)
      assert.deepEqual(t.matchedArms.map(a => a.ruleId), ["accept#0"])
    }
  `,
  )
  expect(cli(join(dest, "../model.sc"), "eval", 0, "-i", JSON.stringify(input))).toMatchObject(
    expected,
  )
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
