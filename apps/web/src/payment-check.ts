import { createActor } from "xstate"
import {
  Declined,
  LookupError,
  Option,
  Result,
  implementPaymentCheck,
  type Reply,
} from "./generated/payment-check.machine.js"
import diagram from "./generated/payment-check.mmd?raw"
import "./payment-check.css"

export const paymentSource = __PAYMENT_SOURCE__
export const paymentDiagram = diagram

const orderId = "A1024"
const scenarios = {
  found: "查获凭据",
  missing: "查询成功，暂无凭据",
  declined: "业务拒绝",
  recover: "首次调用异常，随后恢复",
  offline: "持续调用异常",
  silent: "无响应，等待超时",
}

type Scenario = keyof typeof scenarios
type Log = (entry: string) => void

export function createPaymentCheck(scenario: Scenario, log: Log) {
  let calls = 0
  const machine = implementPaymentCheck({
    actors: {
      lookup(orderId, signal) {
        const attempt = ++calls
        log(`lookup(${orderId}) · 第 ${attempt} 次请求`)
        return new Promise<Reply>((resolve, reject) => {
          signal.throwIfAborted()
          function abort() {
            clearTimeout(timer)
            log("lookup · 已中止请求")
            reject(signal.reason)
          }
          signal.addEventListener("abort", abort, { once: true })
          // A stalled request only settles when the actor cancels it.
          const timer =
            scenario === "silent"
              ? undefined
              : setTimeout(() => {
                  signal.removeEventListener("abort", abort)
                  if (scenario === "offline" || (scenario === "recover" && attempt === 1)) {
                    log("lookup · 抛出 LookupError")
                    reject(LookupError())
                  } else if (scenario === "declined") {
                    resolve(Result.Err(Declined("商户未获查询授权")))
                  } else if (scenario === "missing") {
                    resolve(Result.Ok(Option.None))
                  } else {
                    resolve(Result.Ok(Option.Some(`RCPT-${orderId}`)))
                  }
                }, 900)
        })
      },
    },
    actions: { record: (receipt) => log(`record · 已登记 ${receipt}`) },
    delays: {
      retry: ({ context }) => context.waitMs,
      deadline: () => 4000,
    },
  })
  return createActor(machine)
}

function describeReply(reply: Reply) {
  if (reply._tag === "Err") return `Result.Err(Declined("${reply.error.reason}"))`
  return reply.value._tag === "None"
    ? "Result.Ok(Option.None)"
    : `Result.Ok(Option.Some("${reply.value.value}"))`
}

export function mountPaymentCheck({
  controlsEl,
  pushLog,
  renderSnapshot,
}: {
  controlsEl: HTMLElement
  pushLog: Log
  renderSnapshot: (snapshot: { value: unknown; context: unknown }) => void
}) {
  const form = document.createElement("form")
  form.className = "payment-check"
  form.innerHTML = `
    <label>模拟服务响应<select></select></label>
    <div class="btn-row">
      <button type="submit">查询订单</button>
      <button type="button">取消查询</button>
    </div>
    <div class="payment-result" role="status" aria-atomic="true">
      <small>模拟订单 · ${orderId}</small>
      <strong></strong>
      <code></code>
    </div>`
  controlsEl.append(form)
  const scenario = form.querySelector("select")!
  const submit = form.querySelector<HTMLButtonElement>("[type=submit]")!
  const cancel = form.querySelector<HTMLButtonElement>("[type=button]")!
  const status = form.querySelector("strong")!
  const detail = form.querySelector("code")!
  for (const [value, label] of Object.entries(scenarios)) {
    scenario.add(new window.Option(label, value))
  }

  function start(selected: Scenario) {
    const actor = createPaymentCheck(selected, pushLog)
    actor.subscribe((snapshot) => {
      renderSnapshot(snapshot)
      const { context, value } = snapshot
      const state = typeof value === "string" ? value : value.Routing
      const busy = snapshot.can({ type: "CANCEL" })
      cancel.disabled = !busy
      scenario.disabled = submit.disabled = busy
      submit.textContent = snapshot.status === "done" ? "再次查询" : "查询订单"
      const labels = {
        Idle: "选择响应场景，开始查询",
        Checking: `正在查询 · 第 ${context.retries + 1} 次`,
        Retry: "正在判断是否重试",
        Classify: "正在解析查询结果",
        Saved: "正在记录凭据",
        Waiting: `调用异常 · ${context.waitMs / 1000} 秒后重试`,
        Found: `查获凭据 · ${context.receipt}`,
        Missing: "查询成功，未找到凭据",
        DeclinedPayment: `业务拒绝 · ${context.reason}`,
        Failed: "重试后仍无法连接",
        Cancelled: "已取消查询",
        TimedOut: "查询超时，已中止请求",
      }
      status.textContent = labels[state]
      detail.textContent = context.result ? describeReply(context.result) : ""
      pushLog(`PaymentCheck · ${state}`)
    })
    actor.start()
    return actor
  }

  let selected: Scenario = "found"
  let actor = start(selected)
  form.onsubmit = (event) => {
    event.preventDefault()
    if (submit.disabled) return
    if (actor.getSnapshot().status === "done" || selected !== scenario.value) {
      actor.stop()
      selected = scenario.value as Scenario
      actor = start(selected)
    }
    pushLog(`LOOKUP · ${scenarios[selected]}`)
    actor.send({ type: "LOOKUP", orderId })
  }
  cancel.onclick = () => {
    pushLog("CANCEL")
    actor.send({ type: "CANCEL" })
  }
  return () => {
    actor.stop()
    form.remove()
  }
}
