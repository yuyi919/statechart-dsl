import { setImmediate } from "node:timers/promises"
import { expect, test } from "vite-plus/test"
import { createCheckout } from "../src/checkout"

function start(amount: number, orderId = "A") {
  const logs: string[] = []
  const checkout = createCheckout({ amount, orderId }, (message) => logs.push(message))
  const commits: unknown[] = []
  checkout.actor.subscribe(({ context, value }) => {
    commits.push([value, context.receipt, context.channel])
  })
  checkout.actor.start()
  return { checkout, actor: checkout.actor, commits, logs }
}

test("Review exposes only its local input and decline finishes without a charge", () => {
  const { checkout, actor } = start(100.01)
  expect(actor.getSnapshot().value).toBe("Review")
  expect(actor.getSnapshot().getInputs()).toEqual({ "Checkout.Review": { amount: 100.01 } })
  expect(checkout.pending).toBeUndefined()
  actor.send({ type: "DECLINE" })
  expect(actor.getSnapshot()).toMatchObject({ value: "Declined", status: "done", output: null })
  expect(actor.getSnapshot().getInputs()).toEqual({})
})

test("the threshold goes directly to primary and commits the receipt and channel together", async () => {
  const { checkout, actor, commits } = start(100)
  expect(actor.getSnapshot().getInputs()).toEqual({})
  checkout.pending!.complete()
  await setImmediate()
  expect(commits).toEqual([
    ["Primary", null, ""],
    ["Settled", "receipt-primary-A", "primary"],
  ])
  const settled = actor.getSnapshot()
  if (!settled.matches("Settled")) throw new Error("Expected Settled")
  const receipt: string = settled.context.receipt
  actor.send({ type: "CLOSE" })
  expect(actor.getSnapshot()).toMatchObject({ value: "Complete", status: "done", output: receipt })
})

test("approval leaves Review and switching aborts the original charge before backup settles", async () => {
  const { checkout, actor, commits } = start(120)
  actor.send({ type: "APPROVE" })
  expect(actor.getSnapshot().getInputs()).toEqual({})
  const primary = checkout.pending!
  expect(primary.signal.aborted).toBe(false)
  actor.send({ type: "SWITCH" })
  expect(primary.signal.aborted).toBe(true)
  primary.complete()
  await setImmediate()
  expect(actor.getSnapshot().value).toBe("Backup")
  checkout.pending!.complete()
  await setImmediate()
  expect(commits).toEqual([
    ["Review", null, ""],
    ["Primary", null, ""],
    ["Backup", null, ""],
    ["Settled", "receipt-backup-A", "backup"],
  ])
  actor.send({ type: "CLOSE" })
  expect(actor.getSnapshot().output).toBe("receipt-backup-A")
})

test("stopping a checkout cancels its charge and stale controls cannot settle the next order", async () => {
  const old = start(50)
  old.actor.send({ type: "SWITCH" })
  const charge = old.checkout.pending!
  old.actor.stop()
  expect(charge.signal.aborted).toBe(true)
  expect(old.checkout.pending).toBeUndefined()
  expect(old.logs).toEqual([
    "primary · charge(A) 等待扣款",
    "primary · 已取消扣款",
    "backup · charge(A) 等待扣款",
    "backup · 已取消扣款",
  ])
  const next = start(50, "B")
  charge.complete()
  await setImmediate()
  expect(next.commits).toEqual([["Primary", null, ""]])
  next.checkout.pending!.complete()
  await setImmediate()
  expect(next.actor.getSnapshot().context.receipt).toBe("receipt-primary-B")
  next.actor.stop()
})

test("a queued primary result cannot win after SWITCH", async () => {
  const { checkout, actor, commits } = start(50)
  checkout.pending!.complete()
  actor.send({ type: "SWITCH" })
  await setImmediate()
  expect(commits).toEqual([
    ["Primary", null, ""],
    ["Backup", null, ""],
  ])
  expect(checkout.pending?.channel).toBe("backup")
  actor.stop()
})
