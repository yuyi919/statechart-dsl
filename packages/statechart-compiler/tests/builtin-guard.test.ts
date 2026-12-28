import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import {
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"
import { compileModuleIR, createStatechartServices, type Model } from "../src/index.js"
import { compileDualFixture } from "./dual-fixture.js"

const model = (leaf: string, decl = "", actions = "") => `
type Phase = "Day" | "Night"
type Open = any
type Row = { memo?: string | null, phase: Phase }
machine Game {
  events { GO(day: number, dataIn: Row, opaque: unknown, mixed: string | Open) }
  context { day: number = 0 phase: Phase = "Day" ready: boolean = false }
  ${decl}
  initial A state A { on GO [${leaf}] -> B ${actions} }
  final B
}`

async function errors(source: string) {
  return (await validateStatechartSource(source)).diagnostics.filter((d) => d.severity === "error")
}

test.each([
  'toBe(ctx.phase, "Night")',
  'toBe(event.dataIn.phase, "Day")',
  'toBe(event.type, "GO")',
  "toBe(event.dataIn.memo, null)",
  'toBe(event.dataIn.memo, "")',
  "toBe(ctx.day, -1.5)",
  "not (toBe(event.day, 0) and toBe(ctx.ready, true))",
])("guard leaf %s uses the exact literal domain", async (leaf) => {
  expect(await errors(model(leaf))).toEqual([])
})

test.each([
  ["toBe(ctx.day)", "builtin-arity"],
  ["toBe(ctx.day, 0, true)", "builtin-arity"],
  ["toBe(event.day - ctx.day, 0)", "builtin-field-path"],
  ["toBe(ctx, 0)", "builtin-field-path"],
  ["toBe(Option.None, 0)", "builtin-field-path"],
  ["toBe((ctx.day), 0)", "builtin-field-path"],
  ["toBe(identity(true), true)", "builtin-field-path"],
  ["toBe(ctx.day, 0 - 1)", "builtin-literal"],
  ["toBe(ctx.day, (0))", "builtin-literal"],
  ["toBe(ctx.day, event.day)", "builtin-literal"],
  ["toBe(ctx.ready, identity(true))", "builtin-literal"],
  ["toBe(event.dataIn.memo, undefined)", "builtin-literal"],
  ["toBe(ctx.day, null)", "builtin-literal-type"],
  ['toBe(ctx.phase, "Dusk")', "builtin-literal-type"],
  ['toBe(event.dataIn.phase, "Dusk")', "builtin-literal-type"],
  ['toBe(event.type, "OTHER")', "builtin-literal-type"],
  ["toBe(event.opaque, 1)", "builtin-field-type"],
  ["toBe(event.mixed, 1)", "builtin-field-type"],
  ["toBe(ctx.ready, 1)", "builtin-literal-type"],
  ["identity(toBe(ctx.day, 0))", "builtin-guard-position"],
  ["guard host(toBe(ctx.day, 0))", "builtin-guard-position"],
  ["Option.isSome(ctx.day)", "predicate-call-unavailable"],
])("rejects %s with %s", async (leaf, code) => {
  expect(
    await errors(model(leaf, "guards { host(ok: boolean) } predicate identity(x: boolean) { x }")),
  ).toContainEqual(expect.objectContaining({ code }))
})

test.each(["predicate toBe(x: boolean) { x }", "newtype toBe = number", "error toBe"])(
  "protects the full callable name against %s",
  async (decl) => {
    const examples = [model("toBe(ctx.day, 0)", decl)]
    if (!decl.startsWith("predicate")) examples.push(decl + "\n" + model("toBe(ctx.day, 0)"))
    for (const src of examples)
      expect(await errors(src)).toContainEqual(
        expect.objectContaining({ code: "builtin-predicate-redeclaration" }),
      )
  },
)

test.each([
  ["facts { flag = toBe(ctx.day, 0) }", ""],
  ['predicate bad(x: Row) { toBe(x.phase, "Day") }', ""],
  ["ruleset flag -> boolean { toBe(ctx.day, 0) => true _ => false }", ""],
  ["", "assign { ready = toBe(ctx.day, 0) }"],
  ["actions { report(flag: boolean) }", "/ report(toBe(ctx.day, 0))"],
])("non-guard call in %s %s is forbidden", async (decl, action) => {
  expect(await errors(model("toBe(ctx.day, 0)", decl, action))).toContainEqual(
    expect.objectContaining({ code: "builtin-guard-position" }),
  )
})

test("the guard never exports a proof or changes ordinary comparison", async () => {
  expect(
    await errors(
      model(
        'toBe(event.dataIn.memo, "ok")',
        "actions { show(text: string) }",
        "/ show(event.dataIn.memo)",
      ),
    ),
  ).toContainEqual(expect.objectContaining({ code: "possibly-undefined" }))
  expect(
    await errors(model('toBe(ctx.phase, "Day")', 'facts { dusk = ctx.phase == "Dusk" }')),
  ).toEqual([])
})

test("a bare legacy zero-argument host needs no argument list in its migration", async () => {
  const host = "guards { toBe }"
  expect(await errors(model("toBe", host))).toEqual([
    expect.objectContaining({
      code: "explicit-host-guard",
      message: expect.stringContaining("[guard toBe]"),
    }),
  ])
  expect(await errors(model("guard toBe", host))).toEqual([])
})

test("field domains follow the state input and the exact trigger, including completion payloads", async () => {
  const source = `machine Gate {
    events { GO(x: number) NEXT(x: number) }
    actors { load: Promise<{ready: boolean}> fails unknown }
    initial S(-1)
    state S(n: number) {
      after 2s [toBe(input.n, -1)] -> T
      on GO | NEXT [toBe(event.x, 1)] -> T
      invoke load { onDone [toBe(event.output.ready, true)] -> T }
    }
    final T
  }`
  expect(await errors(source)).toEqual([])
  for (const invalid of [
    source.replace("NEXT(x: number)", "NEXT"),
    source.replace("NEXT(x: number)", "NEXT(x: any)"),
    source.replace("event.output.ready", "event.output.missing"),
    source.replace("onDone", "onError").replace("event.output.ready", "event.error"),
  ])
    expect(await errors(invalid)).toContainEqual(
      expect.objectContaining({ code: "builtin-field-type" }),
    )
})

test("rejects numeric literals that overflow the finite range", async () => {
  expect(
    (await errors(model("toBe(ctx.day, " + "9".repeat(350) + ")"))).map((d) => d.message).join(" "),
  ).toMatch(/finite/i)
})

test("a local host of the same name needs explicit disambiguation", async () => {
  const decl = "guards { toBe(x: number, y: number) }"
  const source = model("toBe(ctx.day, 0)", decl)
  expect(await errors(source)).toEqual([
    expect.objectContaining({
      code: "explicit-host-guard",
      message: expect.stringContaining("[guard toBe(...)]"),
    }),
  ])
  expect(await errors(model("guard toBe(event.day - ctx.day, 0)", decl))).toEqual([])
  expect(
    await errors(model("toBe(ctx.day, 0)", "type toBe = string actions { toBe }", "/ toBe")),
  ).toEqual([])
})

const comparison = `machine Compare {
  events { GO(skip: boolean, item: { memo?: string | null | undefined }) }
  output: boolean
  initial S
  state S {
    on GO [toBe(event.skip, true) or toBe(event.item.memo, null)] -> Yes
    on GO -> No
  }
  final Yes output true
  final No output false
}`
test("literalEq carries no pseudo declarations or callable rules", async () => {
  const source = model("toBe(ctx.day, -1)")
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const doc = await parseHelper<Model>(Statechart)(source, { validation: true })
  expect(doc.diagnostics).toEqual([])
  const ir = compileModuleIR(doc.parseResult.value)
  expect(ir.machines[0]!.states[0]!.transitions[0]).toMatchObject({
    guard: {
      kind: "literalEq",
      field: { kind: "path", path: "ctx.day" },
      literal: { kind: "literal", value: -1 },
    },
  })
  const [machine] = (await outlineStatechartSource(comparison)).machines
  expect(machine!.predicates).toEqual([])
  expect(machine!.contracts!.slots).toEqual([])
  const src = comparison.replace("initial S", "ruleset constant -> number { _ => 1 } initial S")
  const result = await evalStatechartSource(src, {
    context: {},
    event: { type: "GO", skip: true, item: {} },
  })
  expect(result.ok).toBe(true)
  expect(Object.keys(result.results)).toEqual(["constant"])
})

test("both targets compare once on demand and distinguish null from absent, undefined and empty", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(join(import.meta.dirname, "builtin-guard-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture(comparison, onTestFinished, consumer)
  for (const file of ["index", "effect"]) {
    const ts = readFileSync(join(dest, "src", file + ".ts"), "utf8")
    expect(ts).toContain("=== null")
    expect(ts).not.toContain("$toBe")
  }
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
})
