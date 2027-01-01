import { globSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect, test } from "vite-plus/test"
import { imports, sourcePattern } from "../source-imports.ts"
import { importViolation } from "./dependencies.ts"
import { layoutViolations } from "./layout.ts"

const root = resolve("packages/statechart-compiler/src")
const files = globSync(sourcePattern, { cwd: root })
  .map((file) => file.replaceAll("\\", "/"))
  .sort()

function violations(file: string, source: string): string[] {
  const issues: string[] = []
  for (const entry of imports(source, file)) {
    if ("computed" in entry) {
      issues.push(file + " — use an explicit import specifier")
      continue
    }
    const reason = importViolation(file, entry)
    if (reason) issues.push(file + " → " + entry.id + " — " + reason)
  }
  return issues
}

test("new compiler code belongs to a capability within language or runtime", () => {
  expect(layoutViolations(files)).toEqual([])
})

test("moving a capability removes its exception and cannot make room for another flat file", () => {
  const moved = ["runtime/rules/store.ts", "runtime/machine/metrics.ts"]
  expect(layoutViolations(moved, { runtime: [] })).toEqual([])
  const issues = layoutViolations([...moved, "runtime/machine-metrics.ts"], {
    runtime: ["rule-store"],
  })
  expect(issues).toEqual([
    expect.stringContaining("runtime/machine-metrics.ts"),
    expect.stringContaining("runtime/rule-store.ts"),
  ])
})

test("compiler sources respect layer boundaries, including type imports and re-exports", () => {
  expect(
    files.flatMap((file) => violations(file, readFileSync(resolve(root, file), "utf8"))),
  ).toEqual([])
})

test.each([
  ["runtime/machine-core.ts", 'export * from "../mcp/server.js"'],
  ["runtime/machine-core.ts", 'export * from "./machine-api.js"'],
  ["runtime/machine-api.ts", 'import { testStatechartSource } from "../mcp/simulation.js"'],
  ["runtime/machine/dispatch.ts", 'import type { Request } from "../../mcp/simulation.js"'],
  ["runtime/machine-api.ts", 'export * from "../mcp/simulate.js"'],
  ["runtime/machine-api.ts", 'type T = import("../mcp/main.js").T'],
  ["mcp/simulation.ts", 'import("./server.js")'],
  ["mcp/simulation-input.ts", 'import fs from "node:fs"'],
  ["ir/error-guards.ts", 'import { value } from "../runtime/rule-payload.js"'],
  ["language/numeric.ts", 'import { type SourceSpan } from "../ir/model.js"'],
  ["language/completion/filters.ts", 'import("xstate")'],
  ["language/choice.ts", 'import("../runtime/live-machine.js")'],
  ["v6/rule-api.ts", 'import payload from "../runtime/rule-payload.ts"'],
  ["browser.ts", 'require("./cli/../version.js")'],
  ["browser.ts", 'export * from "vscode-languageserver/node"'],
  ["runtime/rules/payload.ts", 'require("fs/promises")'],
  ["runtime/rules/payload.ts", "import(target)"],
])("rejects a dependency from %s via %s", (file, source) => {
  expect(violations(file, source)).toEqual([expect.stringContaining(file)])
})

test.each([
  ["runtime/machine/dispatch.ts", 'import type { MachineIR } from "../../ir/model.js"'],
  ["browser.ts", 'export * from "./runtime/machine-api.js"'],
  ["runtime/machine-api.ts", 'export { testStatechartSource } from "../mcp/simulation.js"'],
  ["mcp/server.ts", 'import "./simulation.js"'],
  ["mcp/simulation.ts", 'import "../runtime/machine-core.js"'],
  ["language/main.ts", 'import "langium/node"'],
  ["runtime/machine-api.ts", 'export type { SimulationStep } from "../mcp/simulate.js"'],
  ["v6/rule-api.ts", 'import payload from "../runtime/rule-payload.ts?raw"'],
  ["ir/fact-keys.ts", "const example = \"import('node:fs')\""],
])("allows %s to use %s", (file, source) => {
  expect(violations(file, source)).toEqual([])
})
