import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { writePackage } from "../src/cli/write-package.js"
import { compileModuleIR } from "../src/ir/lower.js"

// Compile a checked-in fixture with the host's actual optional peers. No
// workspace compiler sources or test runner transforms enter the consumer.
export async function compileDualFixture(
  source: string,
  cleanup: (fn: () => void) => void,
  consumer?: string,
) {
  // Resolve peers and @types/node exactly as the host does, without a
  // node_modules junction from a potentially different Windows drive.
  const stage = mkdtempSync(
    join(import.meta.dirname, "../../../examples/packages/effect-consumer/.dual-"),
  )
  cleanup(() => rmSync(stage, { recursive: true, force: true }))
  const file = join(stage, "model.sc")
  writeFileSync(file, source)
  const [doc] = await loadDocuments([file])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const dest = join(stage, "model")
  writePackage(compileModuleIR(doc!.parseResult.value), dest, "test-model", stage)
  if (consumer) writeFileSync(join(dest, "consumer.mts"), consumer)
  execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--skipLibCheck",
      "--strict",
      "--target",
      "ES2024",
      "--module",
      "NodeNext",
      "--types",
      "node",
      "src/index.ts",
      "src/effect.ts",
      ...(consumer ? ["consumer.mts"] : []),
    ],
    { cwd: dest, stdio: "inherit" },
  )
  return dest
}
