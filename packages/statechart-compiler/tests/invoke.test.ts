import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("invoke handles string lengths, typed guards, outputs and rejection paths", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".invoke-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  copyFileSync(
    join(import.meta.dirname, "../../../examples/models/basics/order-flow.sc"),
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

machine Lengths {
  context { prefix: string = "abc" }
  events { GO(q: string) }
  actions { record(n: number) }
  actors { measure(a: number, b: number): number }
  initial idle
  state idle { exit record(ctx.prefix.length) on GO -> measuring }
  state measuring {
    entry record(event.q.length)
    invoke measure(ctx.prefix.length, event.q.length) { onDone -> done }
  }
  final done
}

machine Lookup {
  actions { save(result: string) }
  guards { valid(result: string) }
  actors { search(keyword: string, limit: number): string }
  initial fetching
  state fetching {
    invoke search("a", 3) {
      onDone [guard valid(event.output)] -> found / save(event.output)
      onDone -> empty
    }
  }
  final found
  final empty
}

machine NoReentry {
  actors { attempt: string }
  actions { start mark record(reason: unknown) }
  guards { retry }
  initial working
  state working {
    entry start
    invoke attempt {
      onDone -> done
      onError [guard retry] -> working / mark, record(event.error)
      onError -> done
    }
  }
  final done
}
`,
  )
  const [doc] = await loadDocuments([lookup])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const source = emitSource(compileModuleIR(doc!.parseResult.value))
  expect(source).toContain("impl.guards.valid(event.output)")
  expect(source).toContain("enqueue(impl.actions.save, event.output)")
  expect(source).toContain("error: unknown")
  writeFileSync(join(stage, "machines.mts"), source)
  copyFileSync(join(import.meta.dirname, "invoke-consumer.mts.txt"), join(stage, "consumer.mts"))
  execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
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
