import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("child aliases bind logic, share module brands and follow the invoking state", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".children-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const parent = join(stage, "checkout.sc")
  const child = join(stage, "payment.sc")
  writeFileSync(
    parent,
    `
machine Checkout {
  input { id: OrderId }
  context { id: OrderId = input.id receipt: Receipt = Receipt.Cancelled }
  output: Receipt
  events { RETRY SWITCH CANCEL }
  actions { audit(result: Receipt) }
  initial charging
  state charging {
    invoke primary: PaymentFlow(orderId: ctx.id) {
      onDone -> paid assign { receipt = event.output } / audit(event.output)
      onError -> second
    }
    on RETRY -> retry(ctx.id)
    on SWITCH -> second
    on CANCEL -> cancelled
  }
  state retry(id: OrderId) {
    invoke primary: PaymentFlow(orderId: input.id) { onDone -> paid assign { receipt = event.output } }
  }
  state second {
    invoke backup: PaymentFlow(orderId: ctx.id) { onDone -> paid assign { receipt = event.output } }
  }
  final paid output ctx.receipt
  final cancelled output ctx.receipt
}
machine Race {
  input { id: OrderId }
  context { id: OrderId = input.id }
  initial waiting
  state waiting {
    invoke left: PaymentFlow(orderId: ctx.id) { onDone -> leftWon }
    invoke right: PaymentFlow(orderId: ctx.id) { onDone -> rightWon }
  }
  final leftWon
  final rightWon
}
machine Outer {
  initial active
  state active {
    initial waiting
    state waiting { invoke job: Empty { onDone -> finished } }
    final finished
    onDone -> done
  }
  final done
}
`,
  )
  writeFileSync(
    child,
    `
newtype OrderId = string
data Receipt { Paid(id: OrderId) Cancelled }
machine PaymentFlow {
  input { orderId: OrderId }
  context { id: OrderId = input.orderId receipt: Receipt = Receipt.Cancelled }
  output: Receipt
  actors { charge(id: OrderId): Receipt }
  actions { audit(result: Receipt) }
  initial charging
  state charging {
    invoke charge(ctx.id) {
      onDone -> paid assign { receipt = event.output } / audit(event.output)
    }
  }
  final paid output ctx.receipt
}
machine Empty { initial done final done }
machine Other { initial done final done }
`,
  )
  const docs = await loadDocuments([parent, child])
  expect(docs.flatMap((d) => d.diagnostics?.filter((e) => e.severity === 1) ?? [])).toEqual([])
  writeFileSync(
    join(stage, "machines.mts"),
    emitSource(compileModuleIR(docs[0]!.parseResult.value)),
  )
  copyFileSync(join(stage, "machines.mts"), join(stage, "other.mts"))
  copyFileSync(join(import.meta.dirname, "child-consumer.mts.txt"), join(stage, "consumer.mts"))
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
