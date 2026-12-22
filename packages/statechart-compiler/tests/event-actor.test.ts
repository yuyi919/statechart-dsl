import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileMachineToXState } from "../src/cli/generator.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("v6 actors isolate raised events and typed notifications", async ({ onTestFinished }) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".protocol-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "machines.sc")
  writeFileSync(
    source,
    `
data Receipt { Paid(id: string) }
machine Checkout {
  context { id: string | null = null n: number = 1 }
  events { BUY(id: string) }
  internalEvents { TICK(count: number) FINISH(result: string) }
  emitted { Notice(receipt: Receipt) Phase(label: string) }
  actions { record(count: number) }
  ruleset decide -> Receipt { _ => Receipt.Paid(event.result) }
  initial Idle
  state Idle {
    exit emit Phase("exit")
    on BUY -> Active(event.id) assign { id = event.id, n = 2 }
      / raise TICK(ctx.n), emit Phase("buy"), raise TICK(3)
  }
  state Active(label: string) where { id: string } {
    entry emit Phase(input.label), raise TICK(ctx.n)
    on TICK / record(event.count), raise FINISH("ok")
    on FINISH -> match decide {
      Receipt.Paid(result) => Seen / emit Phase(ctx.id), emit Notice(Receipt.Paid(result))
    }
  }
  state Seen
}
machine Bounded {
  internalEvents { LOOP }
  guards { budget }
  initial Run
  state Run {
    entry raise LOOP
    on LOOP [budget] / raise LOOP
  }
}
machine OwnFields {
  internalEvents { STEP(__proto__: string, constructor: string) }
  emitted { Seen(__proto__: string | undefined, constructor: string | undefined) }
  initial Start
  state Start {
    entry emit Seen(event.__proto__, event.constructor), raise STEP("first", "second")
    on STEP / emit Seen(event.__proto__, event.constructor)
  }
}
machine Notify {
  emitted { Ready(value: number) }
  actors { load: Promise<number> }
  initial Run
  state Run { invoke load { onDone / emit Ready(event.output) } }
}
`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const model = doc!.parseResult.value
  const code = emitSource(compileModuleIR(model))
  expect(code).not.toContain("as any")
  writeFileSync(join(stage, "machines.mts"), code)
  copyFileSync(join(import.meta.dirname, "event-consumer.mts.txt"), join(stage, "consumer.mts"))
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
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: stage, stdio: "inherit", timeout: 5000 })
  for (const machine of model.machines)
    expect(() => compileMachineToXState(machine, model, "v5")).toThrow(/internalEvents|emitted/)
}, 20000)
