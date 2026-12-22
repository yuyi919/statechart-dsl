import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import {
  compileMachineToXState,
  compileModuleIR,
  createStatechartServices,
  generateFromModel,
  generateImplStub,
  type Model,
} from "../src/index.js"

async function parse(source: string) {
  const parseModel = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parseModel(source, { validation: true })
  expect(doc.parseResult.lexerErrors).toEqual([])
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  return doc.parseResult.value
}

test("input, final output and ordered assignments retain their values and source spans", async () => {
  const source = `machine Checkout {
    input { orderId: string }
    context { id: string = input.orderId receipt: string | null = null }
    output: string | null
    events { RESET(id: string) ROUTE }
    actions { audit(value: string) }
    actors { pay(id: string): Promise<string> }
    ruleset route -> boolean { _ => true }
    initial waiting
    state waiting {
      on RESET -> waiting assign { id = event.id, receipt = ctx.id } / audit(event.id)
      after 1s -> done assign { receipt = null }
      on ROUTE -> match route {
        true => done assign { receipt = "ok" }
        _ => done assign { receipt = null }
      }
      invoke pay(ctx.id) {
        onDone -> done assign { receipt = event.output } / audit(event.output)
        onError -> done assign { receipt = null }
      }
    }
    final done output ctx.receipt
  }`
  const machine = compileModuleIR(await parse(source)).machines[0]!
  expect(machine).toStrictEqual(JSON.parse(JSON.stringify(machine)))
  expect(machine.input).toMatchObject([
    { name: "orderId", type: { kind: "named", name: "string" } },
  ])
  expect(machine.context[0]?.defaultValue).toEqual({ kind: "path", path: "input.orderId" })
  expect(machine.output).toEqual({
    kind: "union",
    members: [
      { kind: "named", name: "string", args: [] },
      { kind: "literal", value: null },
    ],
  })
  expect(machine.states[1]?.output).toEqual({ kind: "path", path: "ctx.receipt" })
  const waiting = machine.states[0]!
  const clear = { assignments: [{ name: "receipt", value: { kind: "literal", value: null } }] }
  expect(waiting.transitions).toMatchObject([
    {
      kind: "event",
      assignments: [
        { name: "id", value: { kind: "path", path: "event.id" } },
        { name: "receipt", value: { kind: "path", path: "ctx.id" } },
      ],
      actions: [{ name: "audit" }],
    },
    { kind: "after", ...clear },
    { kind: "match", arms: [{ assignments: [{ value: { value: "ok" } }] }, clear] },
  ])
  const branches = waiting.invokes[0]!.branches
  expect(branches).toMatchObject([
    { kind: "onDone", assignments: [{ name: "receipt", value: { path: "event.output" } }] },
    { kind: "onError", ...clear },
  ])
  const { start, end } = branches[0]!.assignments![0]!.source
  expect(source.slice(start, end)).toBe("receipt = event.output")
})

test("legacy names remain identifiers and add no optional IR properties", async () => {
  const model = await parse(`machine input {
    context { input: string = "" }
    events { output(assign: string) }
    actions { assign(output: string) }
    actors { input: Promise<string> }
    initial assign
    state assign {
      on output -> output / assign(event.assign)
      invoke input { onDone -> output / assign(event.output), assign(ctx.input) }
    }
    final output
  }`)
  const machine = compileModuleIR(model).machines[0]!
  expect(machine).not.toHaveProperty("initialArgs")
  expect(machine.states[0]).not.toHaveProperty("initialArgs")
  expect(machine.states[0]).not.toHaveProperty("params")
  expect(machine.states[0]).not.toHaveProperty("refinements")
  expect(machine.states[0]!.transitions[0]).not.toHaveProperty("targetArgs")
  expect(machine).not.toHaveProperty("input")
  expect(machine).not.toHaveProperty("output")
  expect(machine.states[1]).not.toHaveProperty("output")
  expect(machine.states[0]!.transitions[0]).not.toHaveProperty("assignments")
  expect(compileMachineToXState(model.machines[0]!, model, "v5")).toContain("inputMachine")
})

test.each([
  'initial outer state outer { initial a("start") state a(id: string) }',
  'context { id: string | null = "x" } initial a state a where { id: string }',
  "input { id: string }",
  'output: string initial done final done output "ok"',
  'context { id: string = "" } initial outer state outer { initial a state a { after 1s -> b assign { id = "x" } } final b }',
])("v5 rejects unsupported declarations and nested patches before emitting %s", async (body) => {
  const model = await parse(`machine Example { ${body} }`)
  const machine = model.machines[0]!
  expect(() => compileMachineToXState(machine, model, "v5")).toThrow(/v5.*v6/)
  expect(() => generateImplStub(machine, "v5")).toThrow(/v5.*v6/)
})

test("v5 checks the entire model before writing the first machine", async () => {
  const model = await parse("machine Legacy {} machine Modern { input { id: string } }")
  const destination = mkdtempSync(join(tmpdir(), "sc-v5-"))
  try {
    expect(() => generateFromModel(model, { destination, target: "v5" })).toThrow(/v5.*Modern.*v6/)
    expect(readdirSync(destination)).toEqual([])
  } finally {
    rmSync(destination, { recursive: true, force: true })
  }
})

test.each([
  "assign {}",
  "assign { ctx.id = 1 }",
  "assign { id = 1 id = 2 }",
  "/ audit assign { id = 1 }",
])("reject malformed or misplaced assignment %s", async (suffix) => {
  const parseModel = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parseModel(`machine M { state a { on GO -> b ${suffix} } final b }`)
  expect(doc.parseResult.parserErrors.length).toBeGreaterThan(0)
})

test.each([
  "state a()",
  "state a where {}",
  "initial a() state a",
  "state a { after 1s -> b() } state b",
])("reject empty state parameter, argument or refinement lists %s", async (body) => {
  const parseModel = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parseModel(`machine M { ${body} }`)
  expect(doc.parseResult.parserErrors.length).toBeGreaterThan(0)
})

test("nested initial arguments, match arms and invoke branches lower independently", async () => {
  const model = await parse(`machine M {
    events { ROUTE }
    actors { pay: Promise<string> }
    ruleset route -> boolean { _ => true }
    initial active
    parallel active {
      region payFlow {
        initial outer("A")
        state outer(id: string) {
          initial waiting("B")
          state waiting(key: string) {
            on ROUTE -> match route { _ => done("C") }
            invoke pay { onDone -> done(event.output) }
          }
          state done(result: string) { after 1s -> waiting("D") }
        }
      }
      region other { initial end final end }
    }
  }`)
  const region = compileModuleIR(model).machines[0]!.states[0]!.children[0]!
  expect(region.initialArgs).toEqual([{ kind: "literal", value: "A" }])
  const outer = region.children[0]!
  expect(outer.initialArgs).toEqual([{ kind: "literal", value: "B" }])
  expect(outer.children[0]).toMatchObject({
    transitions: [{ kind: "match", arms: [{ targetArgs: [{ kind: "literal", value: "C" }] }] }],
    invokes: [{ branches: [{ targetArgs: [{ kind: "path", path: "event.output" }] }] }],
  })
})
