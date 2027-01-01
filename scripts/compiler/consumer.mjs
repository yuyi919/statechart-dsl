import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { build } from "vite-plus"

export function auditExports(pkg, files) {
  const targets = new Set(Object.values(pkg.bin))
  for (const [entry, conditions] of Object.entries(pkg.exports)) {
    if (entry === "./package.json") {
      targets.add(conditions)
      continue
    }
    assert.equal(Object.keys(conditions)[0], "types", entry)
    assert.equal(conditions.import, conditions.default, entry)
    assert.equal(conditions.types, conditions.import.replace(/\.mjs$/, ".d.mts"), entry)
    for (const path of Object.values(conditions)) targets.add(path)
  }
  for (const path of targets) assert.ok(files.includes(path.replace(/^\.\//, "")), path)
}

// Resolve the same installed tarball as a NodeNext host and as a browser app.
// The checker lives in the checkout. The consumer only sees production packages.
export function checkDeclarations(stage) {
  const file = join(stage, "consumer.mts")
  writeFileSync(
    file,
    `
    import { createActor } from "xstate"
    import * as node from "@stateclause/compiler"
    import * as browser from "@stateclause/compiler/browser"
    import "@stateclause/compiler/cli"
    import "@stateclause/compiler/lsp"
    import "@stateclause/compiler/mcp"
    const Limit: typeof node.RuleStepLimitError = browser.RuleStepLimitError
    class Counter {
      total = 0
      note(n: number) { this.total += n }
    }
    const actions = new Counter()
    await node.loadLiveMachine("source", {actions, delays: {wait: () => 1}, onRuleTrace(trace) {
      const step: browser.LiveRuleTrace = trace
      const rules: readonly node.LiveRuleEvaluation[] = step.rules
      const arm: browser.LiveRuleArmTrace | undefined = rules[0]?.matchedArms[0]
      const ruleId: string | undefined = arm?.ruleId
      if (step.outcome === "error") {
        const failed: string | undefined = step.failedRuleset
        // @ts-expect-error Failed calculations have no committed result.
        step.snapshot
      } else {
        const status: string = step.snapshot.status
      }
      // @ts-expect-error Observations cannot be reordered in place.
      trace.rules.reverse()
    }})
    browser.createLiveMachineStore({actions, maxHistory: 2})
    // @ts-expect-error Class hosts must also implement a numeric delay.
    browser.createLiveMachineStore({actions, delays: {wait: () => "later"}})
    for (const api of [node, browser]) {
      const loaded: node.LoadLiveMachineResult = await api.loadLiveMachine("source")
      if (loaded.ok) createActor(loaded.machine).start()
      const store: browser.LiveMachineStore = api.createLiveMachineStore()
      const previous: node.LiveMachineBundle | null = store.rollback()
      const scenario = { steps: [], initial: { state: "Start", calls: [] } }
      await api.simulateStatechartSource("source", scenario)
      await api.testStatechartSource("source", scenario)
      // @ts-expect-error A missing declaration must not silently become any.
      await api.loadLiveMachine(123)
    }
  `,
  )
  const tsc = join(import.meta.dirname, "../../node_modules/typescript/bin/tsc")
  for (const [module, resolution] of [
    ["nodenext", "nodenext"],
    ["esnext", "bundler"],
  ]) {
    execFileSync(
      process.execPath,
      [
        tsc,
        "--ignoreConfig",
        "--strict",
        "--skipLibCheck",
        "--noEmit",
        "--target",
        "ES2023",
        "--module",
        module,
        "--moduleResolution",
        resolution,
        file,
      ],
      { cwd: stage, stdio: "inherit" },
    )
  }
}

// Measure the complete public surface without examples, fixtures or a demo UI.
export async function recordBrowserSize(stage) {
  const entry = join(stage, "compiler-browser.mjs")
  writeFileSync(entry, 'export * from "@stateclause/compiler/browser"')
  const [{ output }] = await build({
    root: stage,
    configFile: false,
    logLevel: "silent",
    build: { write: false, minify: true, lib: { entry, formats: ["iife"], name: "StateClause" } },
  })
  assert.equal(output.length, 1)
  const code = output[0].code
  console.log(
    `@stateclause/compiler/browser (all exports, minified IIFE): ${Buffer.byteLength(code)} bytes, gzip ${gzipSync(code).byteLength} bytes`,
  )
}
