import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("child inputs resolve optional aliases in the child's scope", async ({ onTestFinished }) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".child-input-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "checkout.sc")
  writeFileSync(
    source,
    `
machine Checkout {
  type Maybe = string
  input { key: string | undefined }
  context { id: string | undefined = input.key }
  initial active
  state active { invoke primary: PaymentFlow(orderId: ctx.id) { onDone -> finished } }
  final finished
}
machine PaymentFlow {
  type Maybe = string | undefined
  input { orderId: Maybe }
  context { id: Maybe = input.orderId }
  actions { record(id: Maybe) }
  initial paid
  state paid { entry record(ctx.id) }
}`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const code = emitSource(compileModuleIR(doc!.parseResult.value))
  writeFileSync(
    join(stage, "consumer.mts"),
    code +
      `
import assert from "node:assert/strict"
import { createActor } from "xstate"
const ids = []
const primary = implementPaymentFlow({ actions: { record(id) { ids.push(id) } } })
const checkout = implementCheckout({ children: { primary } })
for (const key of [undefined, "one"]) {
  const actor = createActor(checkout, { input: { key } }).start()
  assert.ifError(actor.getSnapshot().error)
  actor.stop()
}
assert.deepEqual(ids, [undefined, "one"])
`,
  )
  execFileSync(process.execPath, ["consumer.mts"], { cwd: stage, stdio: "inherit" })
})
