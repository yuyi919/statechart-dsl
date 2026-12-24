import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Command } from "commander"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, expectTypeOf, test, vi } from "vite-plus/test"
import {
  compileMachineToXState,
  createStatechartServices,
  generateFromModel,
  generateImplStub,
  type GenerateTarget,
  type Model,
} from "../src/index.js"

test("single-machine v6 exposes its constructors and transitively referenced sibling types", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  await parse("type Key = string type Other = number machine Neighbor {}", {
    documentUri: "file:///a/id.sc",
  })
  await parse("data Outcome { Ok(id: Key) Failed }", { documentUri: "file:///a/types.sc" })
  const doc = await parse(
    `machine Main {
      newtype Local = Outcome
      ruleset decide -> Local { _ => Local(Outcome.Ok("x")) }
    }`,
    { documentUri: "file:///a/main.sc", validation: true },
  )
  expect(doc.diagnostics).toEqual([])
  const machine = doc.parseResult.value.machines[0]!
  const code = compileMachineToXState(machine)
  expect(code).toContain("export function implementMain")
  expect(code).toContain("export const rulesMain")
  expect(code).toContain("export type Key")
  expect(code).toContain("export const Outcome")
  expect(code).toContain("export const Local")
  expect(code).not.toMatch(/Neighbor|Other|mainMachine/)
})

test("explicit v6 regenerates the same code and diagram while preserving the host implementation", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse("machine FooBar { actions { report(n: number) } }", { validation: true })
  const model = doc.parseResult.value
  const destination = mkdtempSync(join(tmpdir(), "sc-regenerate-"))
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    const options = { destination, emitImplStub: true, emitMermaid: true }
    const stub = join(destination, "foo-bar.impl.ts")
    const code = join(destination, "foo-bar.machine.ts")
    const diagram = join(destination, "foo-bar.mmd")
    expect(generateFromModel(model, options)).toEqual([code, stub, diagram])
    const generated = readFileSync(code, "utf8")
    expect(generated).toContain("implementFooBar")
    const generatedStub = readFileSync(stub, "utf8")
    expect(generatedStub).toContain("export const fooBarImplementations")
    expect(generateImplStub(model.machines[0]!, "v6")).toBe(generatedStub)
    const before = readFileSync(diagram, "utf8")
    writeFileSync(stub, "// host")
    writeFileSync(code, "// stale code")
    writeFileSync(diagram, "stale diagram")
    expect(generateFromModel(model, { ...options, target: "v6" })).toEqual([code, diagram])
    expect(readFileSync(code, "utf8")).toBe(generated)
    expect(readFileSync(stub, "utf8")).toBe("// host")
    expect(readFileSync(diagram, "utf8")).toBe(before)
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/foo-bar.impl.ts.*signature/))
  } finally {
    warn.mockRestore()
    rmSync(destination, { recursive: true, force: true })
  }
})

test("single-machine APIs reject unknown targets before creating output", async ({
  onTestFinished,
}) => {
  expectTypeOf<GenerateTarget>().toEqualTypeOf<"v6">()
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse("machine Gate { initial idle final idle }", { validation: true })
  expect(doc.diagnostics).toEqual([])
  const model = doc.parseResult.value
  const machine = model.machines[0]!
  const dir = mkdtempSync(join(tmpdir(), "sc-target-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const destination = join(dir, "out")
  // JavaScript callers can bypass the public TypeScript restriction.
  const target = "unsupported" as GenerateTarget
  const error = "Unknown XState target: unsupported"
  expect(() => compileMachineToXState(machine, model, target)).toThrow(error)
  expect(() => generateImplStub(machine, target)).toThrow(error)
  expect(() => generateFromModel(model, { target, destination })).toThrow(error)
  expect(existsSync(destination)).toBe(false)
})

test("generation diagnoses missing context defaults", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse("machine Counter { context { values: number[] } }", { validation: true })
  expect(() => compileMachineToXState(doc.parseResult.value.machines[0]!)).toThrow(
    "missing context default",
  )
})

test("v6 initializes optional context fields without casting through unknown", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(
    `type Maybe = string | undefined
machine Draft {
  type LocalMaybe = Maybe
  context {
    amount: number | undefined
    label: LocalMaybe
  }
}`,
    { validation: true },
  )
  expect(doc.diagnostics).toEqual([])
  const code = compileMachineToXState(doc.parseResult.value.machines[0]!)
  expect(code).toContain("amount: undefined")
  expect(code).toContain("label: undefined")
  expect(code).not.toContain("as unknown as")
})

test("generate reports the failing file and line via Commander", async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-diagnostic-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, "counter.sc")
  writeFileSync(source, "machine Counter {\n context { list: number[] } }")
  const parse = vi.spyOn(Command.prototype, "parse").mockReturnThis()
  try {
    await import("../src/cli/main.js")
    const cli = parse.mock.contexts[0]
    expect.assert(cli instanceof Command)
    const writeErr = vi.fn()
    cli.exitOverride().configureOutput({ writeErr })
    await expect(
      cli.parseAsync(["generate", source, "-d", dir], { from: "user" }),
    ).rejects.toMatchObject({ exitCode: 1 })
    expect(writeErr).toHaveBeenCalledWith(
      expect.stringMatching(/counter\.sc:2: .*missing context default for list/),
    )
  } finally {
    parse.mockRestore()
  }
})

test("named delay stubs receive a scope even without declared context", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(
    "machine Timer { delays { retry } initial A state A { after retry -> B } final B }",
    { validation: true },
  )
  expect(doc.diagnostics).toEqual([])
  const timer = doc.parseResult.value.machines[0]!
  expect(generateImplStub(timer)).toContain(
    'retry: (_scope) => { throw new Error("Implement delays.retry") }',
  )
})
