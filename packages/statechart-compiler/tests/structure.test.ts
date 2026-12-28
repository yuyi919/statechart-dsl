import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createRequire } from "node:module"
import { expect, test } from "vite-plus/test"
import { createActor, machineToJSON, type AnyStateMachine } from "xstate"
import { outlineStatechartSource } from "../src/browser.js"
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
  const report = await outlineStatechartSource(source)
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
  ["invalid", source.replace("-> ok", "-> missing"), false],
  ["timer", source.replace("on GO", "after 1s"), true],
  ["reentry", source.replace("-> ok", "-> ok reenter"), true],
  ["tags", source.replace("on GO", 'tags "open" on GO'), true],
  ["payload", source.replace("GO }", "GO(id: number) }"), true],
  ["context", source.replace("events", "context { x: number = 1 } events"), true],
] as const)("never strip %s features to manufacture a definition", async (_, text, ok) => {
  const result = await outlineStatechartSource(text)
  expect(result.ok).toBe(ok)
  const structure = result.machines[0]!.structure
  expect(structure).toMatchObject({ dataOnly: false, definition: null, effectsExecuted: false })
  expect(structure.diagnostics[0]?.code).toBe(ok ? "UNSUPPORTED_STRUCTURE" : "INVALID_SOURCE")
})
