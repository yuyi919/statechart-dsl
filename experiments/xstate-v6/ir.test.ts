import assert from "node:assert/strict"
import { test } from "node:test"
import { checkoutModule } from "./ir.ts"

const { machines, types, services } = checkoutModule
const parent = machines.Checkout
const child = machines[parent.children[parent.invoke.src]]

await test("parent and child share types but own their audit slots", () => {
  assert.equal(parent.input, child.input)
  assert.equal(parent.output, child.output)
  assert.ok(types[child.input])
  assert.ok(types[child.output])
  assert.deepEqual(parent.actions, ["logAudit"])
  assert.deepEqual(child.actions, ["logAudit"])
  assert.notEqual(parent.actions, child.actions)
})

await test("chargeCard resolves the child input, receipt, rejection and gateway", () => {
  const operation = child.actors[child.invoke.src]
  assert.equal(operation.input, child.input)
  assert.ok(types[operation.success])
  assert.ok(types[operation.failure])
  assert.deepEqual(operation.requirements, ["PaymentGateway"])
  for (const service of operation.requirements) assert.ok(services.includes(service))
})

await test("PAY audits both decisions and invokes the child only on acceptance", () => {
  assert.equal(parent.match.event, "PAY")
  assert.deepEqual(checkoutModule.rules[parent.match.rule], { field: "amount", gt: 0 })
  const branches = parent.match.branches
  assert.deepEqual(
    branches.map(({ value, target }) => [value, target]),
    [
      [true, parent.invoke.state],
      [false, "Rejected"],
    ],
  )
  for (const branch of branches) assert.ok(parent.actions.includes(branch.action))
})
