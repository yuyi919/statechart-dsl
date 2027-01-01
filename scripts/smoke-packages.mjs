import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { stageCompiler, sample, checkBrowser, checkCommands } from "./smoke-compiler.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const stage = mkdtempSync(join(tmpdir(), "workspace library consumer-"))
// The isolated consumer gets only the generated manifest and dist, no workspace symlinks or src.
function stageLibrary(folder, internalModule) {
  const source = join(root, "packages", folder)
  const pkg = JSON.parse(readFileSync(join(source, "package.json"), "utf8"))
  assert.equal(pkg.exports["."], "./dist/index.mjs")
  assert.ok(!Object.hasOwn(pkg.exports, `./${internalModule}`))
  const dest = join(stage, "node_modules", pkg.name)
  mkdirSync(dest, { recursive: true })
  cpSync(join(source, "package.json"), join(dest, "package.json"))
  cpSync(join(source, "dist"), join(dest, "dist"), { recursive: true })
  assert.match(
    readFileSync(join(dest, "dist", "index.mjs"), "utf8"),
    new RegExp(`\\./${internalModule}\\.mjs`),
  )
  return JSON.stringify(pkg.name)
}

try {
  const contract = stageLibrary("contract", "greeting")
  const shared = stageLibrary("shared", "label")
  stageLibrary("reasoner", "term")
  const compiler = stageCompiler(stage)
  const runtime = join(stage, "consumer.mjs")
  const types = join(stage, "consumer.mts")
  writeFileSync(
    runtime,
    `
    import assert from "node:assert/strict"
    import { parseGreetingResponse } from ${contract}
    import { normalizeLabel } from ${shared}
    import {atom,createReasonerEngine,pred,v} from "@stateclause/reasoner"
    import {compileStatechartSourceToMermaid} from "@stateclause/compiler"
    const engine=createReasonerEngine([])
    engine.facts.assert(pred("active",atom("idle")))
    const {solutions}=engine.query(pred("active",v("state")))
    assert.deepEqual(solutions[0].bindings.get("state"),atom("idle"))
    const diagram=await compileStatechartSourceToMermaid(${JSON.stringify(sample)})
    assert.equal(diagram.machineName,"Sample")
    assert.match(diagram.mermaid,/idle/)
    assert.equal(normalizeLabel("  Ada  "), "Ada")
    assert.equal(parseGreetingResponse({ kind: "greeting", message: "Hello" }).message, "Hello")
  `,
  )
  writeFileSync(
    types,
    `
    import { parseGreetingResponse, type GreetingResponse } from ${contract}
    import { normalizeLabel } from ${shared}
    import {createReasonerEngine,pred,type QueryResult} from "@stateclause/reasoner"
    import {compileMachineToXState,type GenerateTarget,type Machine} from "@stateclause/compiler"
    import {createActor} from "xstate"
    import {
      evalStatechartSource, type EvalSourceReport, loadLiveMachine, createLiveMachineStore,
      type HostExpectation, type HostScenario, type HostScenarioStep,
      simulateStatechartSource, testStatechartSource, type LiveMachineBindings, type SimulationSourceReport,
    } from "@stateclause/compiler/browser"
    import * as compiler from "@stateclause/compiler"
    const initial: HostExpectation = { allowedTargets: ["Ready"], allowedEffects: [] }
    const step: HostScenarioStep = { event: { type: "GO", amount: 1 }, status: "done" }
    const probe: HostScenario = { initial, steps: [step] }
    const contract: compiler.HostContract = { events: { GO: { amount: "number" } }, scenarios: [probe] }
    // @ts-expect-error offline admission accepts guard data only
    const badProbe: compiler.HostScenario = { steps: [], guards: { online: () => true } }
    // @ts-expect-error one step cannot advance time and send an event
    const badStep: compiler.HostScenarioStep = { event: { type: "GO" }, advanceMs: 1 }
    const bindings: LiveMachineBindings = { contract }
    const store: compiler.LiveMachineStore = createLiveMachineStore(bindings)
    const live: compiler.LoadLiveMachineResult = await loadLiveMachine("", bindings)
    if (live.ok) createActor(live.machine).start().stop()
    const budgets = { maxMachineSteps: 10_001, maxExpressionSteps: 20_000 }
    const replay: SimulationSourceReport = await simulateStatechartSource("", { ...budgets, steps: [] })
    if (replay.error?.limit) {
      const limit: compiler.SimulationLimit = replay.error.limit
      const used: number = limit.used
    }
    const scenario = await testStatechartSource("", {
      ...budgets,
      initial: { state: "idle", calls: [], rules: [{ ruleset: "score", value: 7 }] }, steps: [],
    })
    const query:QueryResult=createReasonerEngine([]).query(pred("active"))
    declare const machine:Machine
    const code:string=compileMachineToXState(machine)
    declare const target:GenerateTarget
    const soleTarget:"v6"=target
    const explicit:string=compileMachineToXState(machine,undefined,"v6")
    // @ts-expect-error unsupported generation target
    compileMachineToXState(machine,undefined,"v4")
    const report:EvalSourceReport=await evalStatechartSource("",{context:{},event:{type:"GO"}})
    if (scenario.replay) {
      const verified: compiler.SimulationSourceReport = await compiler.testStatechartSource(scenario.replay)
    }
    const response: GreetingResponse = parseGreetingResponse({ kind: "greeting", message: "Hello" })
    const normalized: string = normalizeLabel(response.message)
    // @ts-expect-error the declaration must describe a string result
    const wrong: number = normalizeLabel(normalized)
  `,
  )
  execFileSync(process.execPath, [runtime], { cwd: stage, stdio: "inherit" })
  const tsc = createRequire(import.meta.url).resolve("ts-compiler/bin/tsc")
  execFileSync(
    process.execPath,
    [tsc, "--noEmit", "--strict", "--module", "NodeNext", "--target", "ES2023", types],
    { cwd: stage, stdio: "inherit" },
  )
  await checkBrowser(stage)
  await checkCommands(stage, compiler, runtime)
  console.log("Isolated runtime, types, browser, CLI, MCP, LSP and missing artifact checks passed")
} finally {
  rmSync(stage, { recursive: true, force: true })
}
