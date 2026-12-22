// smoke-emit-pkg runs this file in the consumer of the installed tarball.
import assert from "node:assert/strict"
import { setImmediate } from "node:timers/promises"
import { implementCheckout, implementPaymentFlow, Ticket } from "@example/lights"
import { createActor } from "xstate"

const calls = []
const audits = []
function bind(alias) {
  return implementPaymentFlow({
    actions: {
      audit(ticket) {
        audits.push([alias, ticket])
      },
    },
    actors: {
      charge(id, signal) {
        const { promise, resolve } = Promise.withResolvers()
        calls.push({ alias, id, signal, resolve })
        return promise
      },
    },
  })
}
const checkout = implementCheckout({
  children: { primary: bind("primary"), backup: bind("backup") },
  actions: {
    audit(ticket) {
      audits.push(["parent", ticket])
    },
  },
})

const one = Ticket("one")
const two = Ticket("two")
const first = createActor(checkout, { input: { orderId: one } }).start()
const second = createActor(checkout, { input: { orderId: two } }).start()
try {
  assert.equal(calls.length, 0)
  first.send({ type: "PAY" })
  second.send({ type: "PAY" })
  const [original, concurrent] = calls
  assert.equal(original.signal.aborted, false)
  first.send({ type: "SWITCH" })
  const fallback = calls[2]
  assert.deepEqual(
    calls.map(({ alias, id }) => [alias, id]),
    [
      ["primary", one],
      ["primary", two],
      ["backup", one],
    ],
  )
  assert.equal(original.signal.aborted, true)
  assert.equal(concurrent.signal.aborted, false)
  assert.equal(fallback.signal.aborted, false)

  // A late response from the cancelled payment must not finish either parent.
  original.resolve(Ticket("stale"))
  await setImmediate()
  assert.equal(first.getSnapshot().value, "retry")
  assert.equal(second.getSnapshot().value, "charging")

  const paid = Ticket("paid")
  const retried = Ticket("retried")
  concurrent.resolve(paid)
  await setImmediate()
  assert.equal(second.getSnapshot().status, "done")
  assert.deepEqual(second.getSnapshot().output, paid)
  assert.equal(first.getSnapshot().value, "retry")
  fallback.resolve(retried)
  await setImmediate()
  assert.equal(first.getSnapshot().status, "done")
  assert.deepEqual(first.getSnapshot().output, retried)
  assert.deepEqual(audits, [
    ["primary", one],
    ["primary", two],
    ["backup", one],
    ["parent", paid],
    ["parent", retried],
  ])
} finally {
  first.stop()
  second.stop()
}
