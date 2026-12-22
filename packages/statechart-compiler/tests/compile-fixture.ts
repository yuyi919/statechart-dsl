import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect } from "vite-plus/test"
import { compileMachineToXState, createStatechartServices, type Model } from "../src/index.js"

import { compileModuleIR } from "../src/ir/lower.js"
import { emitRules } from "../src/v6/rules.js"

// Node-only test helper. Only pass checked-in fixtures, never candidate or user source.
export async function compileFixture<T>(sourceText: string, target: "v5" | "v6" = "v5") {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(sourceText, { validation: true })
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const model = doc.parseResult.value
  const code =
    target === "v6"
      ? emitRules(compileModuleIR(model))
      : compileMachineToXState(model.machines[0]!, model)
  // Load the emitted module with Node's TypeScript support beside the package's xstate dependency.
  const dir = mkdtempSync(join(import.meta.dirname, ".aot-"))
  try {
    const file = join(dir, "probe.mts")
    writeFileSync(file, code)
    const loaded = createRequire(import.meta.url)(file)
    return (target === "v6" ? loaded["rules" + model.machines[0]!.name] : loaded) as T
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
