import { createActor } from "xstate"
import { implementOrderFlow } from "./generated/order-flow.machine.js"
import { implementRiskOrderFlow, type RiskInput } from "./generated/risk-order-flow.machine.js"

export const chargeScenarios = {
  ready: "首次成功",
  recover: "首次断网，重试成功",
  offline: "持续断网",
}

type Log = (entry: string) => void

export function createOrder(scenario: keyof typeof chargeScenarios, log: Log) {
  const machine = implementOrderFlow({
    guards: { isHighValue: (amount) => amount >= 1000 },
    actions: {
      logStart: ({ context }) => log(`entry · charging · retryCount = ${context.retryCount}`),
      recordError: (reason) => log(`recordError · ${String(reason)}`),
      notifyUser: (message) => log(`notifyUser · ${message}`),
    },
    actors: {
      chargeCard(orderId, retryCount, signal) {
        log(`chargeCard(${orderId}) · 第 ${retryCount + 1} 次调用`)
        return new Promise<string>((resolve, reject) => {
          signal.throwIfAborted()
          function cancel() {
            clearTimeout(timer)
            log("chargeCard · 已中止请求")
            reject(signal.reason)
          }
          const timer = setTimeout(() => {
            signal.removeEventListener("abort", cancel)
            if (scenario === "offline" || (scenario === "recover" && retryCount === 0)) {
              reject(new Error("网络不可用，扣款请求未发出"))
            } else {
              resolve(`tx_${orderId}`)
            }
          }, 500)
          signal.addEventListener("abort", cancel, { once: true })
        })
      },
    },
  })
  return createActor(machine)
}

export function createRiskOrder(risk: RiskInput, log: Log) {
  const machine = implementRiskOrderFlow({
    actions: {
      notifyReviewer: (reason) => log(`notifyReviewer · ${reason}`),
      recordReject: (reason) => log(`recordReject · ${reason}`),
    },
  })
  return createActor(machine, { input: { risk } })
}
