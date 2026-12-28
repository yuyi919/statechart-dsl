import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("native choices and container completion in generated v6 actors", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".choice-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "machines.sc")
  writeFileSync(
    source,
    `
machine Route {
  data Decision { Skip Pick(text: string) }
  context { a: string = "A" b: string = "B" receipt: string | null = null matched: boolean = false }
  events { START(ticket: string) NEXT }
  actions { log(text: string) }
  facts { correct = ctx.a == "T" }
  ruleset decide -> Decision { _ => Decision.Pick(ctx.a) }
  initial Idle
  state Idle { on START -> Choose assign { a = event.ticket } }
  choice Choose {
    match decide {
      | Decision.Skip => Idle
      | Decision.Pick(ticket) => Ready(ctx.a) assign {
          a = ctx.b, b = ctx.a, receipt = ticket, matched = facts.correct
        }
    }
  }
  state Ready(original: string) where { receipt: string } {
    entry log(ctx.receipt)
    on NEXT -> match decide { Decision.Pick(text) => Idle / log(text) _ => Idle }
  }
}

machine Direct {
  input { order: { amount: number } }
  context { order: { amount: number } = input.order }
  initial Choose
  choice Choose { match ctx.order.amount { 1 => One 2 => Two _ => Other } }
  final One
  final Two
  final Other
}

machine Join {
  events { LEFT RIGHT CLOSE }
  context { stage: string = "start" }
  actions { log(text: string) }
  guards { admit(text: string) }
  initial Both
  parallel Both {
    onDone [guard admit(ctx.stage)] -> Closing(ctx.stage) assign { stage = "joined" } / log(ctx.stage)
    onDone -> Rejected
    region Left {
      initial Open
      state Open { on LEFT -> Done }
      final Done
    }
    region Right {
      initial Open
      state Open { on RIGHT -> Done }
      final Done
    }
  }
  state Closing(original: string) {
    initial Waiting
    onDone -> Finished assign { stage = input.original } / log(ctx.stage)
    state Waiting { on CLOSE -> Complete }
    final Complete
  }
  final Finished
  final Rejected
}
`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  writeFileSync(join(stage, "machines.mts"), emitSource(compileModuleIR(doc!.parseResult.value)))
  copyFileSync(join(import.meta.dirname, "choice-consumer.mts.txt"), join(stage, "consumer.mts"))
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
