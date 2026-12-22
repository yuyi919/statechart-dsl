import { afterEach, expect, test, vi } from "vite-plus/test"
import { createPaymentCheck } from "../src/payment-check"

// The workspace test runner doesn't load the Web app's Vite defines.
vi.hoisted(() => vi.stubGlobal("__PAYMENT_SOURCE__", ""))

afterEach(() => vi.useRealTimers())

function start(scenario: Parameters<typeof createPaymentCheck>[0]) {
  vi.useFakeTimers()
  const logs: string[] = []
  const actor = createPaymentCheck(scenario, (entry) => logs.push(entry))
  const states: unknown[] = []
  actor.subscribe(({ value }) => states.push(value))
  actor.start()
  actor.send({ type: "LOOKUP", orderId: "A" })
  return { actor, logs, states }
}

test.each([
  ["found", "Found", { _tag: "Ok", value: { _tag: "Some", value: "RCPT-A" } }],
  ["missing", "Missing", { _tag: "Ok", value: { _tag: "None" } }],
  ["declined", "DeclinedPayment", { _tag: "Err", error: { _tag: "Declined" } }],
] as const)("the %s response completes without retry", async (scenario, value, result) => {
  const { actor, logs, states } = start(scenario)
  await vi.runAllTimersAsync()
  expect(states).toEqual(["Idle", "Checking", value])
  expect(actor.getSnapshot()).toMatchObject({ status: "done", context: { result } })
  expect(logs.filter((entry) => entry.includes("record"))).toHaveLength(value === "Found" ? 1 : 0)
})

test.each([
  ["recover", "Found"],
  ["offline", "Failed"],
] as const)("rejection in %s reaches Waiting before a second call", async (scenario, value) => {
  const { actor, states } = start(scenario)
  await vi.runAllTimersAsync()
  expect(states).toEqual(["Idle", "Checking", "Waiting", "Checking", value])
  expect(actor.getSnapshot().status).toBe("done")
})

test("the machine deadline aborts a stalled host request", async () => {
  const { actor, logs } = start("silent")
  await vi.runAllTimersAsync()
  expect(actor.getSnapshot().value).toBe("TimedOut")
  expect(logs).toContain("lookup · 已中止请求")
})

test.each(["Checking", "Waiting"])("cancel in %s stops all work", async (state) => {
  const { actor } = start("recover")
  if (state === "Waiting") await vi.advanceTimersToNextTimerAsync()
  expect(actor.getSnapshot().value).toBe(state)
  actor.send({ type: "CANCEL" })
  await vi.runAllTimersAsync()
  expect(actor.getSnapshot().value).toBe("Cancelled")
})

test("unmounting stops the previous query, including its host timer", async () => {
  const { actor, logs } = start("found")
  actor.stop()
  expect(vi.getTimerCount()).toBe(0)
  expect(logs).toContain("lookup · 已中止请求")
  const count = logs.length
  await vi.runAllTimersAsync()
  expect(logs).toHaveLength(count)
})
