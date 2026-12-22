import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect } from "vite-plus/test"
import { compileMachineToXState, createStatechartServices, type Model } from "../src/index.js"

// Node-only test helper. Only pass checked-in fixtures, never candidate or user source.
export async function compileFixture<T>(sourceText: string, ruleTarget?: "v5" | "v6") {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(sourceText, { validation: true })
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const model = doc.parseResult.value
  const code = compileMachineToXState(model.machines[0]!, model, ruleTarget)
  // Load the emitted module with Node's TypeScript support beside the package's xstate dependency.
  const dir = mkdtempSync(join(import.meta.dirname, ".aot-"))
  try {
    if (ruleTarget === "v5") {
      // Let Node resolve the original bare import against the rollback runtime.
      mkdirSync(join(dir, "node_modules"))
      symlinkSync(
        join(import.meta.dirname, "../node_modules/xstate-v5"),
        join(dir, "node_modules/xstate"),
        "junction",
      )
    }
    const file = join(dir, "probe.mts")
    writeFileSync(file, code)
    const loaded = createRequire(import.meta.url)(file)
    return (ruleTarget === "v6" ? loaded["rules" + model.machines[0]!.name] : loaded) as T
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
