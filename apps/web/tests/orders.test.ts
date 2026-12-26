import { afterEach, expect, test, vi } from "vite-plus/test"
import { RiskLevel } from "../src/generated/risk-order-flow.machine.js"
import { createOrder, createRiskOrder } from "../src/orders"

afterEach(() => vi.useRealTimers())

function submit(scenario: Parameters<typeof createOrder>[0], amount = 500) {
  vi.useFakeTimers()
  const logs: string[] = []
  const actor = createOrder(scenario, (message) => logs.push(message)).start()
  actor.send({ type: "SUBMIT", amount })
  return { actor, logs }
}

test.each([
  ["ready", "paid", 0],
  ["recover", "paid", 1],
  ["offline", "failed", 2],
] as const)(
  "%s uses the model's retry count for every simulated charge",
  async (scenario, value, retryCount) => {
    const { actor, logs } = submit(scenario)
    await vi.runAllTimersAsync()
    expect(actor.getSnapshot()).toMatchObject({ status: "done", value, context: { retryCount } })
    expect(logs.filter((message) => message.startsWith("chargeCard("))).toHaveLength(retryCount + 1)
  },
)

test.each(["APPROVE", "CANCEL", "timeout"] as const)(
  "a high order waits for %s before any call",
  async (outcome) => {
    const { actor, logs } = submit("ready", 1000)
    await vi.advanceTimersByTimeAsync(14999)
    expect(actor.getSnapshot().value).toBe("awaitingApproval")
    expect(logs).toEqual([])
    if (outcome !== "timeout") actor.send({ type: outcome })
    await vi.runAllTimersAsync()
    expect(actor.getSnapshot().value).toBe(outcome === "APPROVE" ? "paid" : "cancelled")
    expect(logs.filter((message) => message.startsWith("chargeCard("))).toHaveLength(
      outcome === "APPROVE" ? 1 : 0,
    )
    expect(logs.filter((message) => message.includes("审批超时"))).toHaveLength(
      outcome === "timeout" ? 1 : 0,
    )
  },
)

test.each([0, 1])(
  "cancelling after %i failures aborts the current call and stops retries",
  async (failures) => {
    const { actor, logs } = submit("offline")
    if (failures) await vi.advanceTimersToNextTimerAsync()
    expect(actor.getSnapshot().context.retryCount).toBe(failures)
    actor.send({ type: "CANCEL" })
    expect(vi.getTimerCount()).toBe(0)
    expect(logs.at(-1)).toBe("chargeCard · 已中止请求")
    const before = [...logs]
    await vi.runAllTimersAsync()
    expect(logs).toEqual(before)
    expect(actor.getSnapshot().value).toBe("cancelled")
  },
)

test.each([
  [RiskLevel.Low, "charging", "PAID", "paid", []],
  [RiskLevel.Medium("audit"), "awaitingApproval", "APPROVE", "paid", ["notifyReviewer · audit"]],
  [RiskLevel.High(81), "rejected", undefined, "rejected", ["recordReject · high_risk"]],
  [RiskLevel.Low, "charging", "CANCEL", "rejected", []],
  [
    { manualFlag: true },
    "awaitingApproval",
    "CANCEL",
    "rejected",
    ["notifyReviewer · manual_flag"],
  ],
] as const)("risk preset %j routes through %s then %s", (risk, first, next, final, actions) => {
  const logs: string[] = []
  const actor = createRiskOrder(risk, (message) => logs.push(message)).start()
  expect(actor.getSnapshot().context.risk).toEqual(risk)
  actor.send({ type: "SUBMIT", money: { amount: 500, currency: "CNY" } })
  expect(actor.getSnapshot().value).toBe(first)
  if (next) actor.send({ type: next })
  if (next === "APPROVE") {
    expect(actor.getSnapshot().value).toBe("charging")
    actor.send({ type: "PAID" })
  }
  expect(actor.getSnapshot()).toMatchObject({ value: final, status: "done" })
  expect(logs).toEqual(actions)
})
