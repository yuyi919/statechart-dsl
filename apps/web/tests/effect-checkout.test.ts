import { expect, test } from "vite-plus/test"
import { runCheckout } from "../src/effect-checkout"

function start(recover = false) {
  const controller = new AbortController()
  const logs: string[] = []
  const states: unknown[] = []
  let channel: string | null = null
  const session = runCheckout(
    {
      pushLog: (line) => logs.push(line),
      renderSnapshot: (snapshot) => states.push(snapshot.value),
      pending: (value) => {
        channel = value
      },
    },
    recover,
    controller.signal,
  )
  return { ...session, controller, logs, states, channel: () => channel }
}

test("the Effect checkout releases primary before settling the standby", async () => {
  const run = start()
  await expect.poll(run.channel).toBe("主通道")
  run.act("SWITCH")
  await expect.poll(run.channel).toBe("备用通道")
  await expect.poll(() => run.logs).toContain("主通道 · 已中断并释放资源")
  run.act("approve")
  await expect(run.done).resolves.toBe("receipt-two")
  expect(run.states).toContain("retry")
  expect(run.states.at(-1)).toBe("complete")
})

test.each([false, true])("Effect checkout declines with catchTag recovery %s", async (recover) => {
  const run = start(recover)
  await expect.poll(run.channel).toBe("主通道")
  run.act("decline")
  await expect(run.done).resolves.toBe(recover ? "recovered-limit" : "failed")
  expect(run.logs.some((l) => l.includes("onError · PaymentDeclined"))).toBe(!recover)
})

test("CANCEL completes the parent, leaving the page interrupts a pending checkout quietly", async () => {
  const run = start()
  await expect.poll(run.channel).toBe("主通道")
  run.act("CANCEL")
  await expect(run.done).resolves.toBe("cancelled")
  expect(run.logs).toContain("主通道 · 已中断并释放资源")
  const leaving = start()
  await expect.poll(leaving.channel).toBe("主通道")
  const before = [...leaving.logs]
  leaving.controller.abort()
  await expect(leaving.done).rejects.toBeDefined()
  expect(leaving.logs).toEqual(before)
})
