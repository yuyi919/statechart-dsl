import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileMachineToXState } from "../src/cli/generator.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("actor input, output and simultaneous context patches across v6 transitions", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".assignment-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "machines.sc")
  writeFileSync(
    source,
    `
machine Checkout {
  type ChargeResult = Promise<string>
  input { orderId: string }
  context { id: string = input.orderId receipt: string | null = null }
  output: string | null
  events { PAY(previous: string) }
  actors { charge(id: string): ChargeResult }
  actions { audit(previous: string | null) }
  initial idle
  state idle { on PAY -> charging assign { receipt = event.previous } }
  state charging {
    invoke charge(ctx.id) {
      onDone -> paid assign { receipt = event.output } / audit(ctx.receipt)
      onError -> failed assign { receipt = null } / audit(ctx.receipt)
    }
  }
  final paid output ctx.receipt
  final failed output null
}

machine Swap {
  data Decision { Take(next: string) Skip }
  context { a: string = "A" b: string = "B" selected: boolean = false }
  events { SWAP PICK(next: string) }
  actions { see(a: string, b: string) }
  facts(event: SWAP | PICK) { take = event.next == "C" }
  ruleset pick(event: SWAP | PICK) -> Decision {
    facts.take => Decision.Take(event.next)
    _ => Decision.Skip
  }
  initial idle
  state idle {
    on SWAP -> waiting assign { a = ctx.b, b = ctx.a } / see(ctx.a, ctx.b)
  }
  state waiting {
    entry see(ctx.a, ctx.b)
    after 1s -> ready assign { b = "timer" } / see(ctx.a, ctx.b)
  }
  state ready {
    on PICK -> match pick(event) {
      Decision.Take(next) => done assign { a = next, selected = facts.take } / see(ctx.a, ctx.b)
      _ => done assign { b = "skipped" }
    }
  }
  final done
}
`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const model = doc!.parseResult.value
  writeFileSync(join(stage, "checkout.mts"), compileMachineToXState(model.machines[0]!, model))
  writeFileSync(join(stage, "machines.mts"), emitSource(compileModuleIR(model)))
  copyFileSync(
    join(import.meta.dirname, "assignment-consumer.mts.txt"),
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
