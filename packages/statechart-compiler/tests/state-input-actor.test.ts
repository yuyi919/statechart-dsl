import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("state input lifetime, transition scope and snapshot narrowing", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".state-input-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "machines.sc")
  writeFileSync(
    source,
    `
machine Nested {
  actions { log(value: number) }
  actors { watch(value: number): Promise<string> }
  events { SELF LEAVE }
  initial Parent
  state Parent {
    initial Child("hello")
    on SELF -> Parent
    state Child(text: string) {
      entry log(input.text.length)
      exit log(input.text.length)
      invoke watch(input.text.length) {}
      on LEAVE -> Outside / log(input.text.length)
    }
  }
  state Outside
}
machine Literal {
  context { value: string | null = "ok" }
  events { FIRE }
  initial Ok
  state Ok where { value: string } {
    on FIRE -> Another assign { value = "ready" }
  }
  state Another where { value: "ready" } { on FIRE -> Ok }
}
machine Demo {
  input { name: string }
  context { input: string = input.name receipt: string | null = null saved: string }
  events { FAIL(reason: string) SELF UP SILENT PAY }
  actions { log(value: string) }
  guards { valid(reason: string) }
  actors { watch(reason: string): Promise<string> }
  initial Idle
  state Idle { on FAIL -> Failed(event.reason) assign { receipt = ctx.input } }
  state Failed(reason: string) where { receipt: string } {
    initial Child("child")
    entry log(input.reason), log(ctx.receipt)
    exit log(input.reason)
    invoke watch(input.reason) {
      onDone -> Settled(input.reason) assign { receipt = event.output }
      onError -> Idle / log(input.reason)
    }
    on SELF [guard valid(input.reason)] -> Failed assign { saved = input.reason } / log(input.reason)
    on SILENT -> Idle assign { receipt = null }
    on PAY -> Settled(input.reason)
    state Child(reason: string) {
      on UP -> Failed assign { saved = input.reason } / log(input.reason)
      on SILENT -> Failed
    }
  }
  state Settled(reason: string) where { receipt: string } {
    entry log(input.reason), log(ctx.receipt)
    after 1s -> Idle / log(input.reason)
  }
}
machine Branch {
  data Choice { Pick(text: string) }
  events { NEXT SHADOW }
  actions { log(value: string) }
  ruleset choose -> Choice { _ => Choice.Pick("bound") }
  initial Waiting("first")
  state Waiting(reason: string) {
    on SHADOW -> match choose {
      Choice.Pick(input) => Waiting / log(input)
    }
    on NEXT -> match choose {
      Choice.Pick(text) => Pending(input.reason, text) / log(input.reason)
    }
  }
  state Pending(original: string, second: string) {
    after 1s -> Waiting(input.second) / log(input.original)
  }
}
`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  writeFileSync(join(stage, "machines.mts"), emitSource(compileModuleIR(doc!.parseResult.value)))
  copyFileSync(
    join(import.meta.dirname, "state-input-consumer.mts.txt"),
    join(stage, "consumer.mts"),
  )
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
}, 20000)
