import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createRequire } from "node:module"
import { expect, test } from "vite-plus/test"
import { createActor, machineToJSON, type AnyStateMachine } from "xstate"
import { outlineStatechartSource, validateStatechartSource } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

const source = `machine Demo {
  events { GO }
  initial waiting
  state waiting { on GO -> ok }
  final ok
}`

test("only the independent projection runs without an evaluator and matches the trusted actor", async ({
  onTestFinished,
}) => {
  expect(await validateStatechartSource(source)).toMatchObject({ ok: true, diagnostics: [] })
  const report = await outlineStatechartSource(source)
  expect(report.ok).toBe(true)
  const structure = report.machines[0]!.structure
  expect(structure).toEqual({
    layer: "structure",
    effectsExecuted: false,
    dataOnly: true,
    diagnostics: [],
    definition: {
      id: "Demo",
      initial: "waiting",
      states: { waiting: { on: { GO: { target: "#Demo.ok" } } }, ok: { type: "final" } },
    },
  })
  const { implementDemo } = await compileFixture<{
    implementDemo(this: void, impl: object): AnyStateMachine
  }>(source)
  const machine = implementDemo({})
  const actor = createActor(machine)
  const event = { type: "GO" }
  const snapshot = () => {
    const { value, status } = actor.getSnapshot()
    return { value, status }
  }
  actor.start()
  const initial = snapshot()
  actor.send(event)
  const final = snapshot()
  actor.stop()
  expect([initial, final]).toEqual([
    { value: "waiting", status: "active" },
    { value: "ok", status: "done" },
  ])

  const cwd = mkdtempSync(join(tmpdir(), "outline-"))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const cli = join(
    createRequire(import.meta.url).resolve("xstate/package.json"),
    "../bin/xstate.js",
  )
  writeFileSync(join(cwd, "events.json"), JSON.stringify([event]))
  function run(command: string, definition: unknown, status: number): unknown {
    writeFileSync(join(cwd, "machine.json"), JSON.stringify(definition))
    const args = [cli, command, "machine.json"]
    if (command === "simulate") args.push("events.json")
    const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 5000 })
    expect(result.status, result.stderr || result.stdout).toBe(status)
    return JSON.parse(result.stdout)
  }
  expect(run("validate", structure.definition, 0)).toMatchObject({
    ok: true,
    result: { valid: true, scope: "definition", runtimePayloadValidation: false },
  })
  expect(run("simulate", structure.definition, 0)).toMatchObject({
    ok: true,
    result: { effectsExecuted: false, trace: [{ snapshot: initial }, { event, snapshot: final }] },
  })
  for (const command of ["validate", "simulate"]) {
    expect(run(command, machineToJSON(machine), 1)).toMatchObject({
      ok: false,
      error: {
        code: "EVALUATOR_REQUIRED",
        details: { paths: expect.arrayContaining(["/context", "/states/waiting/on/GO"]) },
      },
    })
  }
})

test("the documented Gate runs both guard outcomes without a data-only definition", async () => {
  const guide = readFileSync(join(import.meta.dirname, "../../../docs/XSTATE-COVERAGE.md"), "utf8")
  const gate = guide.match(/^```sc\r?\n(machine Gate \{[\s\S]*?)^```/m)?.[1]
  expect.assert(gate, "Expected the Gate model in XSTATE-COVERAGE.md")
  expect(await validateStatechartSource(gate)).toMatchObject({ ok: true, diagnostics: [] })
  const report = await outlineStatechartSource(gate)
  expect(report).toMatchObject({ ok: true, diagnostics: [] })
  const machine = report.machines[0]!
  expect(machine.contracts?.slots).toEqual([])
  expect(machine.structure).toMatchObject({
    layer: "structure",
    effectsExecuted: false,
    dataOnly: false,
    definition: null,
    diagnostics: ["ContextSection", "guard on GO", "assignments on ENABLE"].map((feature) => ({
      code: "UNSUPPORTED_STRUCTURE",
      message: expect.stringContaining(feature),
    })),
  })

  const { implementGate } = await compileFixture<{
    implementGate(this: void, impl: object): AnyStateMachine
  }>(gate)
  const actor = createActor(implementGate({})).start()
  try {
    actor.send({ type: "GO" })
    expect(actor.getSnapshot()).toMatchObject({
      value: "waiting",
      status: "active",
      context: { ready: false },
    })
    actor.send({ type: "ENABLE" })
    expect(actor.getSnapshot()).toMatchObject({
      value: "waiting",
      status: "active",
      context: { ready: true },
    })
    actor.send({ type: "GO" })
    expect(actor.getSnapshot()).toMatchObject({
      value: "ok",
      status: "done",
      context: { ready: true },
    })
  } finally {
    actor.stop()
  }
})

test.each([
  [
    "unknown target",
    source.replace("-> ok", "-> missing"),
    false,
    "INVALID_SOURCE",
    /Could not resolve reference.*missing/,
  ],
  [
    "missing default",
    source.replace("events", "context { values: number[] } events"),
    true,
    "UNSUPPORTED_STRUCTURE",
    /missing context default for values/,
  ],
] as const)(
  "the CLI rejects %s independently of the projection result",
  async (_, text, ok, code, error) => {
    const validation = await validateStatechartSource(text)
    const report = await outlineStatechartSource(text)
    expect(validation.ok).toBe(ok)
    expect(report.ok).toBe(ok)
    expect(report.diagnostics).toEqual(validation.diagnostics)
    expect(report.machines[0]!.structure).toMatchObject({
      dataOnly: false,
      definition: null,
      effectsExecuted: false,
      diagnostics: [{ code }],
    })
    const cwd = mkdtempSync(join(tmpdir(), "outline-generate-"))
    try {
      writeFileSync(join(cwd, "demo.sc"), text)
      const result = spawnSync(
        process.execPath,
        [join(import.meta.dirname, "../dist/cli/main.mjs"), "generate", "demo.sc", "-d", "."],
        { cwd, encoding: "utf8", timeout: 10000 },
      )
      expect(result.status, result.stderr || result.stdout).toBe(1)
      expect(result.stderr).toMatch(error)
      expect(existsSync(join(cwd, "demo.machine.ts"))).toBe(false)
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  },
  15000,
)

test("implementation requirements stay local to each machine and never invalidate a legal outline", async () => {
  const result = await outlineStatechartSource(
    source +
      `
machine Gate {
  actions { audit }
  guards { ready }
  actors { fetch: Promise<string> }
  delays { wait }
  events { GO }
  initial idle
  state idle { on GO [guard ready] -> ok / audit }
  final ok
}`,
  )
  expect(result.ok, result.diagnostics.map((d) => d.message).join("\n")).toBe(true)
  expect(result.machines[0]!.structure.dataOnly).toBe(true)
  const gate = result.machines[1]!.structure
  expect(gate).toMatchObject({ dataOnly: false, definition: null, effectsExecuted: false })
  expect(gate.diagnostics.filter((d) => d.code === "IMPLEMENTATION_REQUIRED")).toMatchObject(
    ["actions.audit", "guards.ready", "actors.fetch", "delays.wait"].map((implementation, i) => ({
      implementation,
      line: 8 + i,
      column: expect.any(Number),
    })),
  )
})

test.each([
  ["timer", source.replace("on GO", "after 1s")],
  ["reentry", source.replace("-> ok", "-> ok reenter")],
  ["tags", source.replace("on GO", 'tags "open" on GO')],
  ["payload", source.replace("GO }", "GO(id: number) }")],
  ["context", source.replace("events", "context { x: number = 1 } events")],
] as const)("never strip %s features to manufacture a definition", async (_, text) => {
  const result = await outlineStatechartSource(text)
  expect(result.ok).toBe(true)
  const structure = result.machines[0]!.structure
  expect(structure).toMatchObject({ dataOnly: false, definition: null, effectsExecuted: false })
  expect(structure.diagnostics[0]?.code).toBe("UNSUPPORTED_STRUCTURE")
})
