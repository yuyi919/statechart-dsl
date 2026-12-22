import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("invoke emits typed guards, outputs and rejection paths", async ({ onTestFinished }) => {
  const dir = process.env.STATECLAUSE_V6_DIR
  const stage = mkdtempSync(join(dir || tmpdir(), ".invoke-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  copyFileSync(
    join(import.meta.dirname, "../../../apps/web/statecharts/order-flow.sc"),
    join(stage, "order-flow.sc"),
  )
  const lookup = join(stage, "lookup.sc")
  writeFileSync(
    lookup,
    `
type Query = string | undefined
data Filter { SearchBy(q: Query) }
machine Search {
  events { GO(q: string) CANCEL EMPTY }
  actors { find(q: string): string }
  initial idle
  state idle { on GO -> searching on EMPTY -> searching }
  state searching {
    invoke find(event.q) { onDone -> done }
    on CANCEL -> idle
  }
  final done
}

machine OptionalSearch {
  events { GO(q: string) EMPTY }
  actors { find(q: Query, filter: Filter): string }
  initial idle
  state idle { on GO -> searching on EMPTY -> searching }
  state searching { invoke find(event.q, Filter.SearchBy(event.q)) { onDone -> done } }
  final done
}

machine Lookup {
  actions { save(result: string) }
  guards { valid(result: string) }
  actors { search(keyword: string, limit: number): string }
  initial fetching
  state fetching {
    invoke search("a", 3) {
      onDone [valid(event.output)] -> found / save(event.output)
      onDone -> empty
    }
  }
  final found
  final empty
}
`,
  )
  const [doc] = await loadDocuments([lookup])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const source = emitSource(compileModuleIR(doc!.parseResult.value))
  expect(source).toContain("impl.guards.valid(event.output)")
  expect(source).toContain("enqueue(impl.actions.save, event.output)")
  expect(source).toContain("error: unknown")
  if (!dir) return
  writeFileSync(join(stage, "machines.mts"), source)
  copyFileSync(join(import.meta.dirname, "invoke-consumer.mts.txt"), join(stage, "consumer.mts"))
  execFileSync(
    process.execPath,
    [
      resolve(dir, "node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--strict",
      "--types",
      "node",
      "--module",
      "NodeNext",
      "--target",
      "ES2024",
      "--declaration",
      "consumer.mts",
    ],
    { cwd: stage, stdio: "inherit" },
  )
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: stage, stdio: "inherit" })
}, 15000)
