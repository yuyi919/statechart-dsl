import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Command } from "commander"
import { expect, test, vi } from "vite-plus/test"
import { generateFromModel } from "../src/cli/generator.js"
import { packageLayout } from "../src/cli/package-layout.js"
import { writePackage } from "../src/cli/write-package.js"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

vi.mock("../src/cli/generator.js", () => ({
  generateFromModel: vi.fn(() => {
    throw new Error("unexpected v5 generator")
  }),
  compileMachineToXState: vi.fn(() => {
    throw new Error("unexpected v5 compiler")
  }),
}))

function fixture(cleanup: (fn: () => void) => void) {
  const root = mkdtempSync(join(tmpdir(), "emit-pkg-"))
  cleanup(() => rmSync(root, { force: true, recursive: true }))
  const source = join(root, "gate.sc")
  const dest = join(root, "generated")
  writeFileSync(
    join(root, "types.sc"),
    `type Code = string
type R0 = Code
type GateImplementations = string
type setup = string
type Enqueue = number`,
  )
  writeFileSync(
    source,
    `machine Gate {
    events { OPEN(code: Code) RESET }
    actions { note(code: R0, attempt: Enqueue) }
    initial locked
    state locked { on OPEN -> unlocked / note(event.code, 1) on RESET -> locked / note(event.type, 2) }
    final unlocked
  }`,
  )
  return { root, source, dest }
}

test("emit-pkg command uses the serializable module IR without v5 generation", async ({
  onTestFinished,
}) => {
  const { root, source, dest } = fixture(onTestFinished)
  const parse = vi.spyOn(Command.prototype, "parse").mockReturnThis()
  const lower = vi.spyOn(await import("../src/ir/lower.js"), "compileModuleIR")
  try {
    await import("../src/cli/main.js")
    const cli = parse.mock.contexts[0]
    expect.assert(cli instanceof Command)
    await cli.parseAsync(["emit-pkg", root, "-d", dest], { from: "user" })
    expect(lower).toHaveBeenCalledOnce()
    expect(generateFromModel).not.toHaveBeenCalled()
    const emitted = readFileSync(join(dest, "src/index.ts"), "utf8")
    expect(emitted).toBe(
      packageLayout(emitSource(JSON.parse(JSON.stringify(lower.mock.results[0]!.value)))),
    )
    expect(emitted).not.toMatch(/^[ \t]+$/m)
    expect(emitted).toContain("export type Code = string")
    expect(emitted).toContain("implementGate")
    expect(emitted).toContain("enqueue(impl.actions.note, event.type, 2)")
    expect(emitted).toContain("arg0: R0, arg1: Enqueue")
    expect(emitted).not.toContain("file://")
    expect(emitted).not.toContain(source)
  } finally {
    parse.mockRestore()
    lower.mockRestore()
  }
})

test("preflight protects existing files, directory links and modified generated files", async ({
  onTestFinished,
}) => {
  const { root, source, dest } = fixture(onTestFinished)
  const [doc] = await loadDocuments([source])
  const ir = compileModuleIR(doc!.parseResult.value)
  const emit = () => writePackage(ir, dest, "example")
  mkdirSync(dest)
  const src = join(dest, "src")
  symlinkSync(root, src, "junction")
  expect(emit).toThrow(/real directory/)
  expect(readdirSync(dest)).toEqual(["src"])
  rmSync(src)
  mkdirSync(src)
  const entry = join(src, "index.ts")
  writeFileSync(entry, "host")
  expect(emit).toThrow(/overwrite/)
  expect(readFileSync(entry, "utf8")).toBe("host")
  expect(readdirSync(dest)).toEqual(["src"])
  rmSync(entry)
  emit()
  const before = readFileSync(entry, "utf8")
  ir.machines[0]!.name = "Other"
  emit()
  expect(readFileSync(entry, "utf8")).not.toBe(before)
  writeFileSync(entry, "host edit")
  expect(emit).toThrow(/overwrite/)
  expect(readFileSync(entry, "utf8")).toBe("host edit")
})

test("unsupported syntax never falls back or emits a partial package", async ({
  onTestFinished,
}) => {
  const { root, source, dest } = fixture(onTestFinished)
  writeFileSync(
    source,
    `machine Gate { initial outer state outer { initial constructor final constructor } }`,
  )
  const [doc] = await loadDocuments([source])
  const ir = compileModuleIR(doc!.parseResult.value)
  expect(() => writePackage(ir, dest, "example")).toThrow(/gate.sc:1: .*constructor/)
  expect(readdirSync(root)).not.toContain("generated")
})

test("generated packages reject unowned dist contents and unexpected exports", async ({
  onTestFinished,
}) => {
  const { source, dest } = fixture(onTestFinished)
  const [doc] = await loadDocuments([source])
  const ir = compileModuleIR(doc!.parseResult.value)
  const emit = () => writePackage(ir, dest, "example")
  mkdirSync(join(dest, "dist"), { recursive: true })
  const host = join(dest, "dist/host.ts")
  writeFileSync(host, "host")
  expect(emit).toThrow(/nonempty dist/)
  expect(readFileSync(host, "utf8")).toBe("host")
  rmSync(host)
  emit()
  const path = join(dest, "package.json")
  const pkg = JSON.parse(readFileSync(path, "utf8"))
  expect(pkg.files).toEqual(["dist/index.mjs", "dist/index.d.mts"])
  const custom = JSON.stringify({ ...pkg, exports: { "./custom": "./dist/custom.mjs" } })
  writeFileSync(path, custom)
  expect(emit).toThrow(/exports/)
  expect(readFileSync(path, "utf8")).toBe(custom)
})

test("the Web example modules emit all machines with rules and actors", async () => {
  const [harbor] = await loadDocuments([
    join(import.meta.dirname, "../../../examples/models/fog-harbor/fog-harbor.sc"),
  ])
  const game = emitSource(compileModuleIR(harbor!.parseResult.value))
  expect(game).toContain("rulesFogHarbor")
  const [basic] = await loadDocuments([
    join(import.meta.dirname, "../../../examples/models/basics/traffic-light.sc"),
  ])
  const ir = compileModuleIR(basic!.parseResult.value)
  expect(ir.machines).toHaveLength(5)
  const source = emitSource(ir)
  for (const machine of ir.machines) {
    expect(source).toContain("implement" + machine.name)
    for (const state of machine.states) expect(source).toContain(state.name + ": {")
  }
  expect(source).toContain("#CheckoutFlow.active.payment.paid")
  expect(source).toContain("impl.guards.isHighValue(event.amount")
  expect(source.indexOf("impl.guards.isHighValue(event.amount")).toBeLessThan(
    source.indexOf("#OrderFlow.charging"),
  )
  const [tour] = await loadDocuments([
    join(import.meta.dirname, "../../../examples/models/features/full-syntax-tour.sc"),
  ])
  const example = emitSource(compileModuleIR(tour!.parseResult.value))
  expect(example).toContain("implementFullSyntaxTour")
  const stage = mkdtempSync(join(import.meta.dirname, ".structures-"))
  try {
    writeFileSync(join(stage, "trees.mts"), source)
    writeFileSync(join(stage, "example.mts"), example)
    writeFileSync(join(stage, "game.mts"), game)
    typeCheck(join(stage, "trees.mts"), join(stage, "example.mts"), join(stage, "game.mts"))
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}, 15000)

test("timer guards and hooks observe v5 event names even with a Readonly alias", async ({
  onTestFinished,
}) => {
  const { source } = fixture(onTestFinished)
  writeFileSync(
    source,
    `type Readonly = string
machine Clock {
  context { label: Readonly = "test" }
  actions { log(label: string) }
  guards { allow(label: string) }
  initial top
  state top {
    initial a
    state a {
      exit log(event.type)
      after 5ms [allow(event.type)] -> b / log(event.type)
    }
    state b { entry log(event.type) }
  }
}`,
  )
  const [doc] = await loadDocuments([source])
  const code = emitSource(compileModuleIR(doc!.parseResult.value))
  expect(code).not.toContain("Readonly<")
  const stage = mkdtempSync(join(import.meta.dirname, ".timer-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  writeFileSync(
    join(stage, "clock.mts"),
    code +
      `
import {createActor, SimulatedClock} from "xstate"
const clock = new SimulatedClock()
const log: string[] = []
const actor = createActor(implementClock({
  guards:{allow(label,{context}){log.push(label); return context.label==="test"}},
  actions:{log(label,{event}){log.push(label,event.type)}}
}),{clock}).start()
clock.increment(5)
actor.stop()
console.log(JSON.stringify(log))
`,
  )
  const output = execFileSync(process.execPath, [join(stage, "clock.mts")], { encoding: "utf8" })
  expect(JSON.parse(output)).toEqual(Array(7).fill("xstate.after.5.Clock.top.a"))
})

test("rule-only machines expose a factory without synthetic states", async ({ onTestFinished }) => {
  const { source } = fixture(onTestFinished)
  writeFileSync(
    source,
    `machine Policy {
    context { amount: number = 5 }
    facts { positive = ctx.amount > 0 }
    ruleset accept strategy first -> boolean { | facts.positive => true _ => false }
  }`,
  )
  const [doc] = await loadDocuments([source])
  const code = emitSource(compileModuleIR(doc!.parseResult.value))
  expect(code).toContain("implementPolicy")
  expect(code).not.toContain("initial:")
  expect(
    runConsumer(
      onTestFinished,
      code +
        `
import { createActor } from "xstate"
const actor = createActor(implementPolicy({})).start()
const { context } = actor.getSnapshot()
console.log(rulesPolicy.evalRule_accept({ context, event: { type: "CHECK" } }))
actor.stop()
`,
    ),
  ).toBe("true")
}, 15000)

test("a TypeError ADT cannot shadow required-slot errors", async ({ onTestFinished }) => {
  const { source } = fixture(onTestFinished)
  writeFileSync(source, "data TypeError { Bad }\n" + readFileSync(source, "utf8"))
  const [doc] = await loadDocuments([source])
  expect(emitSource(compileModuleIR(doc!.parseResult.value))).toContain(
    'new globalThis.TypeError("Gate requires actions.note")',
  )
})

function typeCheck(...files: string[]) {
  execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "ES2024",
      "--noEmit",
      ...files,
    ],
    { stdio: "inherit" },
  )
}

test("dual packages retain aliases sharing a factory or rule name", async ({ onTestFinished }) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".consumer-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "aliases.sc")
  writeFileSync(
    source,
    `type implementPolicy = string
type rulesPolicy = number
machine Policy { ruleset pass -> boolean { _ => true } }`,
  )
  const [doc] = await loadDocuments([source])
  writePackage(compileModuleIR(doc!.parseResult.value), join(stage, "dual"), "dual", stage)
  const consumer = join(stage, "consumer.mts")
  writeFileSync(
    consumer,
    `import { implementPolicy, rulesPolicy } from "./dual/src/index.js"
const label: implementPolicy = implementPolicy({}).id
const count: rulesPolicy = Object.keys(rulesPolicy).length`,
  )
  typeCheck(consumer)
}, 15000)

function runConsumer(onTestFinished: (fn: () => void) => void, code: string) {
  const stage = mkdtempSync(join(import.meta.dirname, ".consumer-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const file = join(stage, "consumer.mts")
  writeFileSync(file, code)
  typeCheck(file)
  return execFileSync(process.execPath, [file], { encoding: "utf8" }).trim()
}

test("exit and entry actions read optional and required event fields", async ({
  onTestFinished,
}) => {
  const { source } = fixture(onTestFinished)
  writeFileSync(
    source,
    `machine Search {
    events { QUERY(q: string) CLEAR }
    actions { remember(q: string) show(q: string | undefined) }
    initial idle
    state idle { exit remember(event.q) on QUERY -> results }
    state results { entry show(event.q) exit show(event.q) on CLEAR -> idle }
  }`,
  )
  const [doc] = await loadDocuments([source])
  const code = emitSource(compileModuleIR(doc!.parseResult.value))
  const result = runConsumer(
    onTestFinished,
    code +
      `
import { createActor } from "xstate"
const log: string[] = []
const actor = createActor(implementSearch({actions: {
  remember(q) { log.push(q) },
  show(q) { log.push(q ?? "empty") }
}})).start()
actor.send({type:"QUERY", q:"abc"})
actor.send({type:"CLEAR"})
actor.stop()
console.log(JSON.stringify(log))
`,
  )
  expect(JSON.parse(result)).toEqual(["abc", "abc", "empty"])
  expect(code).toContain('$required($field(event, "q"), "Search.remember event.q")')
  expect(code).toContain('enqueue(impl.actions.show, $field(event, "q"))')
}, 15000)

test("only the Effect target needs service identities and owns all additional files", async ({
  onTestFinished,
}) => {
  const { source, root, dest } = fixture(onTestFinished)
  writeFileSync(
    source,
    `services { Billing }
machine Checkout {
  actors { charge: Promise<string> requires Billing }
  initial Waiting
  state Waiting { invoke charge {} }
}`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const ir = compileModuleIR(doc!.parseResult.value)
  const name = "@demo/payment"
  writePackage(ir, dest, name)
  expect(readFileSync(join(dest, "src/index.ts"), "utf8")).not.toContain("Billing")
  const extended = join(root, "effect")
  const generate = () => writePackage(ir, extended, name, root)
  expect(generate).toThrow(/services.Billing/)
  expect(readdirSync(root)).not.toContain("effect")
  writeFileSync(
    join(root, "stateclause.module.json"),
    JSON.stringify({
      services: { Billing: { module: "@demo/host", export: "PaymentApi", version: "1.0.0" } },
    }),
  )
  generate()
  const stamp = join(extended, ".stateclause.json")
  const original = readFileSync(stamp, "utf8")
  expect(Object.keys(JSON.parse(original))).toEqual(
    expect.arrayContaining(["src/core.ts", "src/rules.ts", "src/effect.ts"]),
  )
  const manifest = JSON.parse(readFileSync(join(extended, "package.json"), "utf8"))
  expect(manifest.peerDependenciesMeta).toMatchObject({
    "@demo/host": { optional: true },
    effect: { optional: true },
    "@xstate/effect": { optional: true },
  })
  expect(manifest.files).toEqual(
    expect.arrayContaining(["dist/core.mjs", "dist/effect.d.mts", "dist/rules.mjs"]),
  )
  generate()
  expect(readFileSync(stamp, "utf8")).toBe(original)
  for (const entry of ["core", "effect", "rules"]) {
    const path = join(extended, "src", entry + ".ts")
    const content = readFileSync(path, "utf8")
    writeFileSync(path, "// edited")
    expect(generate).toThrow(/Refusing to overwrite/)
    expect(readFileSync(path, "utf8")).toBe("// edited")
    writeFileSync(path, content)
  }
})

test("the Effect depth cap counts the operation itself and leaves pure emission available", async ({
  onTestFinished,
}) => {
  const { source, root, dest } = fixture(onTestFinished)
  const leaf = "machine Leaf { actors { work: string } initial Idle state Idle { invoke work {} } }"
  const chain = (n: number) =>
    Array.from(
      { length: n },
      (_, i) => `machine Parent${i} {
    initial Running
    state Running { invoke job: ${i ? "Parent" + (i - 1) : "Leaf"} {} }
  }`,
    ).join("\n")
  for (const parents of [9, 10]) {
    writeFileSync(source, leaf + "\n" + chain(parents))
    const [doc] = await loadDocuments([source])
    expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
    const ir = compileModuleIR(doc!.parseResult.value)
    expect(() => emitSource(ir)).not.toThrow()
    const generate = () => writePackage(ir, dest, "depth", root)
    if (parents === 9) expect(generate).not.toThrow()
    else expect(generate).toThrow(/at most 10 invoke edges/)
  }
})

test("package layout follows nested states and shares only target-independent helpers", async ({
  onTestFinished,
}) => {
  const { root, dest } = fixture(onTestFinished)
  const model = join(import.meta.dirname, "../../../examples/models/effect-checkout")
  const [doc] = await loadDocuments([join(model, "checkout.sc")])
  const ir = compileModuleIR(doc!.parseResult.value)
  writePackage(ir, dest, "checkout")
  writePackage(ir, join(root, "dual"), "checkout", model)
  const read = (file: string) => readFileSync(join(root, file), "utf8")
  // The previous writer checks these keys in insertion order, including after pack.
  const previousKeys = ["package.json", "tsconfig.json", "vite.config.ts", "src/index.ts"]
  expect(Object.keys(JSON.parse(read("generated/.stateclause.json")))).toEqual(previousKeys)
  expect(Object.keys(JSON.parse(read("dual/.stateclause.json")))).toEqual([
    ...previousKeys,
    "src/effect.ts",
    "src/rules.ts",
    "src/core.ts",
  ])
  const pure = read("generated/src/index.ts")
  const index = read("dual/src/index.ts")
  const effect = read("dual/src/effect.ts")
  const core = read("dual/src/core.ts")
  for (const output of [pure, index, effect]) {
    expect(output).toContain("    states: {\n      charging: {\n        invoke:")
    expect(output).toContain(
      "    context: ({ input }: { input: { id: string } }): $PaymentFlowContext => ({\n      receipt: input?.id\n    }),",
    )
    expect(output).toContain("declare const $module: unique symbol")
    expect(output).toContain("new globalThis.WeakSet<object>()")
  }
  for (const output of [pure, core]) {
    expect(output).toContain("function $event(")
    expect(output).toContain("type $Enqueue =")
    expect(output).toContain("function $childCheck<")
  }
  for (const output of [index, effect])
    expect(output).not.toMatch(/function \$(event|childCheck)|type \$Enqueue =/)
  for (const output of [pure, index, effect, core]) {
    expect(output).not.toMatch(/[ \t]$|\n{3}|\r/m)
    expect(output.endsWith("\n")).toBe(true)
    expect(output.split("\n").filter((line) => line.length > 150)).toEqual([])
  }
})

test("layout preserves quoted delimiters, nested choice and unrelated machines", async ({
  onTestFinished,
}) => {
  const { source, dest } = fixture(onTestFinished)
  writeFileSync(
    source,
    `machine Router {
    context { label: string = "initial" }
    initial outer
    state outer {
      initial Route
      choice Route { match ctx.label { | "a" => A | _ => B } }
      final A
      final B
    }
  }
  machine Other { initial Idle state Idle {} }`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const ir = compileModuleIR(doc!.parseResult.value)
  const emit = () => {
    writePackage(ir, dest, "router")
    return readFileSync(join(dest, "src/index.ts"), "utf8")
  }
  const before = emit()
  expect(before).toContain('        states: {\n          Route: {\n            type: "choice"')
  const value = '  "quoted" \\ // {[(<,;=> || && | >)]}\n'.repeat(5)
  ir.machines.find((m) => m.name === "Router")!.context[0]!.defaultValue = {
    kind: "literal",
    value,
  }
  expect(emit()).toBe(before.replace('"initial"', JSON.stringify(value)))
})

test("upgrade requires matching ownership and leaves unchanged files untouched", async ({
  onTestFinished,
}) => {
  const { source, dest } = fixture(onTestFinished)
  const [doc] = await loadDocuments([source])
  const ir = compileModuleIR(doc!.parseResult.value)
  const emit = () => writePackage(ir, dest, "gate")
  emit()
  const entry = join(dest, "src/index.ts")
  const stamp = join(dest, ".stateclause.json")
  const read = () => readFileSync(entry, "utf8")
  const current = read()
  const hashes = JSON.parse(readFileSync(stamp, "utf8"))
  const legacy = emitSource(ir)
  expect(legacy).not.toBe(current)
  writeFileSync(entry, legacy)
  expect(emit).toThrow(/overwrite/)
  hashes["src/index.ts"] = createHash("sha256").update(legacy).digest("hex")
  writeFileSync(stamp, JSON.stringify(hashes, null, 2) + "\n")
  emit()
  expect(read()).toBe(current)
  for (const file of [entry, stamp]) utimesSync(file, 1, 1)
  emit()
  for (const file of [entry, stamp]) expect(statSync(file).mtimeMs).toBe(1000)
})
