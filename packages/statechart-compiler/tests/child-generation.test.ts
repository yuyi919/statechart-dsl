import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Command } from "commander"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test, vi } from "vite-plus/test"
import {
  compileMachineToXState,
  compileModuleIR,
  createStatechartServices,
  generateFromModel,
  generateImplStub,
  type Model,
} from "../src/index.js"

const child = `machine PaymentFlow {
  input { orderId: string retries: number }
  initial paid
  final paid
}`
const parent = `machine Checkout {
  context { id: string = "A" }
  initial active
  state active {
    initial waiting
    state waiting {
      invoke primary: PaymentFlow(retries: 2, orderId: ctx.id) {
        onDone -> ok
        onError -> failed
      }
    }
    final ok
    final failed
  }
}`

async function parse(source: string) {
  const parseModel = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parseModel(source, { validation: true })
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  return doc.parseResult.value
}

test("child invokes retain alias, named arguments in source order, and scoped branches", async () => {
  const source = child + "\n" + parent
  const ir = compileModuleIR(await parse(source))
  const invoke = ir.machines[1]!.states[0]!.children[0]!.invokes[0]!
  expect(invoke).toStrictEqual(JSON.parse(JSON.stringify(invoke)))
  expect(invoke).toMatchObject({
    alias: "primary",
    child: "PaymentFlow",
    inputs: [
      { name: "retries", value: { kind: "literal", value: 2 } },
      { name: "orderId", value: { kind: "path", path: "ctx.id" } },
    ],
    branches: [
      { kind: "onDone", target: "active.ok" },
      { kind: "onError", target: "active.failed" },
    ],
  })
  expect(invoke).not.toHaveProperty("actor")
  expect(invoke).not.toHaveProperty("args")
  expect.assert("inputs" in invoke)
  const { start, end } = invoke.inputs[1]!.source
  expect(source.slice(start, end)).toBe("orderId: ctx.id")
})

test.each(["", "()"])("accepts a child with no inputs written as Child%s", async (suffix) => {
  const model = await parse(`machine Parent {
    initial start
    state start { invoke worker: Child${suffix} { onDone -> done } }
    final done
  }
  machine Child { initial done final done }`)
  expect(compileModuleIR(model).machines[0]!.states[0]!.invokes).toMatchObject([
    { alias: "worker", child: "Child", inputs: [] },
  ])
})

test.each(["Child(id: ctx.id)", "worker: Child(ctx.id)", "worker: Child(id = ctx.id)"])(
  "rejects malformed child call %s",
  async (call) => {
    const parseModel = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
    const doc = await parseModel(`machine Parent { state start { invoke ${call} {} } }`)
    expect(doc.parseResult.parserErrors.length).toBeGreaterThan(0)
  },
)

test("single-machine APIs reject composition before creating output", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-child-api-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const destination = join(dir, "out")
  const model = await parse(child + "\n" + parent)
  const checkout = model.machines[1]!
  for (const target of ["v6", "v5"] as const) {
    expect(() => compileMachineToXState(checkout, model, target)).toThrow(/Checkout.*emit-pkg/)
    expect(() => generateImplStub(checkout, target)).toThrow(/Checkout.*emit-pkg/)
    expect(() => generateFromModel(model, { destination, target })).toThrow(/Checkout.*emit-pkg/)
    expect(existsSync(destination)).toBe(false)
  }
  expect(compileMachineToXState(model.machines[0]!, model)).toContain("implementPaymentFlow")
})

test("generate preflights only selected files before writing machines, stubs or diagrams", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-child-cli-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const paymentFile = join(dir, "PaymentFlow.sc")
  const parentFile = join(dir, "Store.sc")
  writeFileSync(paymentFile, child)
  writeFileSync(parentFile, parent)
  const out = join(dir, "out")
  const command = vi.spyOn(Command.prototype, "parse").mockReturnThis()
  try {
    await import("../src/cli/main.js")
    const cli = command.mock.contexts[0]
    expect.assert(cli instanceof Command)
    const writeErr = vi.fn()
    cli.exitOverride().configureOutput({ writeErr })
    for (const input of [parentFile, dir]) {
      writeErr.mockClear()
      await expect(
        cli.parseAsync(["generate", input, "-d", out, "--impl", "--mermaid"], { from: "user" }),
      ).rejects.toMatchObject({ exitCode: 1 })
      expect(writeErr).toHaveBeenCalledWith(expect.stringMatching(/Store\.sc:.*Checkout.*emit-pkg/))
      expect(existsSync(out)).toBe(false)
    }
    writeFileSync(parentFile, parent.replace("PaymentFlow", "MissingFlow"))
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("unexpected process.exit")
    })
    try {
      for (const [input, target] of [
        [parentFile, "v6"],
        [dir, "v5"],
      ] as const) {
        errors.mockClear()
        writeErr.mockClear()
        await expect(
          cli.parseAsync(
            ["generate", input, "-d", out, "--target", target, "--impl", "--mermaid"],
            {
              from: "user",
            },
          ),
        ).rejects.toMatchObject({ exitCode: 1 })
        expect(errors).toHaveBeenCalledWith(
          expect.stringContaining("Unknown child machine 'MissingFlow'"),
        )
        expect(writeErr).toHaveBeenCalledWith(
          expect.stringMatching(/Store\.sc:.*Checkout.*MissingFlow.*emit-pkg/),
        )
        expect(existsSync(out)).toBe(false)
      }
    } finally {
      exit.mockRestore()
      errors.mockRestore()
    }
    await cli.parseAsync(["generate", paymentFile, "-d", out, "--target", "v6"], { from: "user" })
    expect(readFileSync(join(out, "payment-flow.machine.ts"), "utf8")).toContain(
      "implementPaymentFlow",
    )
  } finally {
    command.mockRestore()
  }
})
