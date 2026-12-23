import "./style.css"
import { greetingPath, parseGreetingResponse } from "@stateclause/contract"
import { maxLabelLength, normalizeLabel } from "@stateclause/shared"
import { createActor } from "xstate"
import { restoreActor } from "xstate/persist"

import { createCheckout } from "./checkout"
import { mountHarbor } from "./harbor/game"
import { highlightState, renderMermaid } from "./mermaid-view"
import { mountPaymentCheck } from "./payment-check"

import { implementTrafficLight } from "./generated/traffic-light.machine.js"
import { implementCheckoutFlow } from "./generated/checkout-flow.machine.js"
import { implementOrderFlow } from "./generated/order-flow.machine.js"
import {
  OrderId,
  RiskLevel,
  implementRiskOrderFlow,
  type RiskInput,
} from "./generated/risk-order-flow.machine.js"

import trafficSc from "../../../examples/models/basics/traffic-light.sc?raw"
import checkoutSc from "../../../examples/models/basics/checkout-parallel.sc?raw"
import orderSc from "../../../examples/models/basics/order-flow.sc?raw"
import riskSc from "../../../examples/models/basics/risk-order.sc?raw"
import emotionSc from "../../../examples/models/basics/emotion-intake.sc?raw"

import paymentSource from "../../../examples/models/features/payment-check.sc?raw"
import effectSource from "../../../examples/models/effect-checkout/checkout.sc?raw"
import checkoutParent from "../../../examples/models/checkout/checkout.sc?raw"
import checkoutChild from "../../../examples/models/checkout/payment.sc?raw"

import paymentDiagram from "./generated/payment-check.mmd?raw"
import trafficMmd from "./generated/traffic-light.mmd?raw"
import checkoutMmd from "./generated/checkout-flow.mmd?raw"
import orderMmd from "./generated/order-flow.mmd?raw"
import riskMmd from "./generated/risk-order-flow.mmd?raw"
import emotionMmd from "./generated/emotion-intake-engine.mmd?raw"

const checkoutSource = [checkoutParent, checkoutChild].join("\n")

type DemoKey =
  | "traffic"
  | "parallel"
  | "order"
  | "risk"
  | "emotion"
  | "effect"
  | "package"
  | "payment"
  | "harbor"

const titleEl = document.querySelector<HTMLHeadingElement>("#demo-title")!
const descEl = document.querySelector<HTMLParagraphElement>("#demo-desc")!
const stateEl = document.querySelector<HTMLElement>("#state-value")!
const controlsEl = document.querySelector<HTMLDivElement>("#demo-controls")!
const ctxEl = document.querySelector<HTMLPreElement>("#context-view")!
const logEl = document.querySelector<HTMLUListElement>("#event-log")!
const dslEl = document.querySelector<HTMLPreElement>("#dsl-source")!
const mmdEl = document.querySelector<HTMLPreElement>("#mermaid-source")!
const diagramEl = document.querySelector<HTMLDivElement>("#mermaid-diagram")!
const resetBtn = document.querySelector<HTMLButtonElement>("#reset-btn")!
const tabs = Array.from(document.querySelectorAll<HTMLAnchorElement>("#demo-tabs a[data-demo]"))
const more = document.querySelector<HTMLDetailsElement>("#more-demos")!
const game = document.querySelector<HTMLElement>("#harbor-game")!
const playground = document.querySelector<HTMLElement>(".app")!

let activeKey: DemoKey
let cleanupDemo: (() => void) | null = null
let logs: string[] = []

function pushLog(entry: string) {
  const ts = new Date().toLocaleTimeString()
  logs = [`[${ts}] ${entry}`, ...logs.slice(0, 19)]
  logEl.innerHTML = logs.map((l) => `<li>${escapeHtml(l)}</li>`).join("")
}

function escapeHtml(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}

function showMermaid(source: string | Promise<string>) {
  void renderMermaid(diagramEl, mmdEl, source)
}

async function checkoutDiagram(source: string) {
  const { compileStatechartSourceToMermaid } = await import("@stateclause/compiler/browser")
  const report = await compileStatechartSourceToMermaid(source)
  if (!report.ok) throw new Error(report.error)
  const machines = report.machines.map(
    ({ name, mermaid }) => mermaid.replace(/^stateDiagram-v2/, `state ${name} {`) + "\n}",
  )
  return ["stateDiagram-v2", ...machines].join("\n")
}

function renderSnapshot(snap: { value: unknown; context: unknown }) {
  highlightState(diagramEl, snap.value)
  stateEl.textContent = typeof snap.value === "string" ? snap.value : JSON.stringify(snap.value)
  ctxEl.textContent = JSON.stringify(snap.context ?? {}, null, 2)
}

function mountDemo(key: DemoKey) {
  activeKey = key
  cleanupDemo?.()
  cleanupDemo = null
  logs = []
  logEl.innerHTML = ""
  controlsEl.innerHTML = ""
  highlightState(diagramEl, undefined)

  for (const tab of tabs) {
    if (tab.dataset.demo === key) tab.setAttribute("aria-current", "page")
    else tab.removeAttribute("aria-current")
  }
  game.hidden = key !== "harbor"
  if (game.hidden) game.querySelector("dialog")?.close()
  playground.hidden = !game.hidden
  document.body.classList.toggle("at-harbor", !game.hidden)
  if (key === "harbor") {
    // No timers or host effects. Keep this investigation alive while the other demos run.
    if (!game.hasChildNodes()) mountHarbor(game)
    return
  }
  if (key === "payment") {
    titleEl.textContent = "PaymentCheck · 支付查询"
    descEl.textContent =
      "选择模拟响应，观察查无凭据、业务拒绝和调用异常的区别。只有调用异常会自动重试一次。"
    dslEl.textContent = paymentSource
    showMermaid(paymentDiagram)
    cleanupDemo = mountPaymentCheck({ controlsEl, pushLog, renderSnapshot })
    return
  }

  if (key === "traffic") {
    titleEl.textContent = "TrafficLight · 交通灯"
    descEl.textContent =
      "交通灯按 after 定时切换。发送 NEXT 可提前切换，EMERGENCY 进入闪烁状态，RESUME 恢复红灯。"
    dslEl.textContent = trafficSc
    showMermaid(trafficMmd)

    const machine = implementTrafficLight({
      actions: {
        logTransition: (note) => pushLog(`action: logTransition("${note}")`),
      },
    })
    const actor = createActor(machine)
    actor.subscribe(renderSnapshot)
    actor.start()
    cleanupDemo = () => actor.stop()

    controlsEl.append(
      makeButtonRow([
        ["NEXT", () => actor.send({ type: "NEXT" })],
        ["EMERGENCY", () => actor.send({ type: "EMERGENCY" })],
        ["RESUME", () => actor.send({ type: "RESUME" })],
      ]),
    )
    return
  }

  if (key === "parallel") {
    titleEl.textContent = "CheckoutFlow (并行状态)"
    descEl.textContent = "parallel active 内包含 payment 与 shipping 两个独立正交 region。"
    dslEl.textContent = checkoutSc
    showMermaid(checkoutMmd)

    const actor = createActor(implementCheckoutFlow({}))
    actor.subscribe(renderSnapshot)
    actor.start()
    cleanupDemo = () => actor.stop()

    controlsEl.append(
      makeButtonRow([
        [
          "PAY_OK (payment)",
          () => {
            pushLog("send PAY_OK")
            actor.send({ type: "PAY_OK" })
          },
        ],
        [
          "SHIP_OK (shipping)",
          () => {
            pushLog("send SHIP_OK")
            actor.send({ type: "SHIP_OK" })
          },
        ],
      ]),
    )
    return
  }

  if (key === "order") {
    titleEl.textContent = "OrderFlow (异步 Invoke + 取消 + 超时)"
    descEl.textContent =
      "高额订单 (>= 1000) 进入审批，15 秒后超时。扣款失败时，自转移与 v5 一样不会重新进入 charging。可取消或重置后再试。"
    dslEl.textContent = orderSc
    showMermaid(orderMmd)

    let shouldFail = false
    let retries = 0

    const machine = implementOrderFlow({
      guards: {
        isHighValue: (amount) => amount >= 1000,
        canRetry: () => retries < 2,
      },
      actions: {
        logStart: () => pushLog("entry: logStart (charging)"),
        incRetry: () => {
          retries += 1
          pushLog(`action: incRetry (count=${retries})`)
        },
        recordError: (reason) => pushLog(`action: recordError("${String(reason)}")`),
        notifyUser: (msg) => pushLog(`action: notifyUser("${msg}")`),
      },
      actors: {
        chargeCard: async (orderId, signal) => {
          pushLog(`invoke: chargeCard(${orderId})...`)
          await new Promise<void>((resolve, reject) => {
            signal.throwIfAborted()
            const timer = setTimeout(() => {
              signal.removeEventListener("abort", cancel)
              resolve()
            }, 500)
            function cancel() {
              clearTimeout(timer)
              reject(signal.reason)
            }
            signal.addEventListener("abort", cancel, { once: true })
          })
          if (shouldFail) throw new Error("card_declined")
          return `tx_${orderId}`
        },
      },
    })

    const actor = createActor(machine)
    actor.subscribe(renderSnapshot)
    actor.start()
    cleanupDemo = () => actor.stop()

    const row1 = document.createElement("div")
    row1.className = "btn-row"
    const failCheckbox = document.createElement("input")
    failCheckbox.type = "checkbox"
    failCheckbox.id = "fail-charge"
    failCheckbox.addEventListener("change", () => {
      shouldFail = failCheckbox.checked
    })
    const failLabel = document.createElement("label")
    failLabel.htmlFor = "fail-charge"
    failLabel.textContent = "模拟扣款失败（仅记录重试次数，不再次扣款）"
    row1.append(failCheckbox, failLabel)

    controlsEl.append(
      row1,
      makeButtonRow([
        [
          "SUBMIT (500)",
          () => {
            pushLog("send SUBMIT(500)")
            actor.send({ type: "SUBMIT", amount: 500 })
          },
        ],
        [
          "SUBMIT (2000 高额)",
          () => {
            pushLog("send SUBMIT(2000)")
            actor.send({ type: "SUBMIT", amount: 2000 })
          },
        ],
        [
          "APPROVE",
          () => {
            pushLog("send APPROVE")
            actor.send({ type: "APPROVE" })
          },
        ],
        [
          "CANCEL",
          () => {
            pushLog("send CANCEL")
            actor.send({ type: "CANCEL" })
          },
        ],
      ]),
    )
    return
  }

  if (key === "effect") {
    titleEl.textContent = "Effect · 支付与取消"
    descEl.textContent = "由 Effect 驱动主备支付子机。切换或取消时，在日志中查看中断与资源释放。"
    stateEl.textContent = "正在加载…"
    ctxEl.textContent = "{}"
    dslEl.textContent = effectSource
    showMermaid(checkoutDiagram(effectSource))
    let cancelled = false
    cleanupDemo = () => {
      cancelled = true
    }
    void import("./effect-checkout").then(
      ({ mountEffectCheckout }) => {
        if (cancelled) return
        stateEl.textContent = "待启动"
        cleanupDemo = mountEffectCheckout(controlsEl, { pushLog, renderSnapshot })
      },
      () => {
        if (!cancelled) stateEl.textContent = "Effect 加载失败，请点 Reset 重试"
      },
    )
    return
  }

  if (key === "package") {
    titleEl.textContent = "Checkout (主备支付)"
    descEl.textContent =
      "金额 > 100 需审核，其余直接扣款。可在模拟扣款完成前切换到备用通道。开始新订单会停止当前流程。"
    dslEl.textContent = checkoutSource
    showMermaid(checkoutDiagram(checkoutSource))
    cleanupDemo = mountCheckout()
    return
  }

  if (key === "emotion") {
    titleEl.textContent = "EmotionIntake (LLM 动态规则 + 零 eval 热替换)"
    descEl.textContent =
      "基于 @stateclause/compiler/browser，支持前端直接编辑或由 OpenAI/MiniMax 动态改写 .sc，Langium 校验失败自动回传修复，通过后热替换并展示规则 Trace。"
    dslEl.textContent = emotionSc
    showMermaid(emotionMmd)
    stateEl.textContent = "正在加载规则…"
    ctxEl.textContent = "{}"
    let cancelled = false
    cleanupDemo = () => {
      cancelled = true
    }
    void import("./emotion-playground").then(
      ({ mountEmotionIntakePlayground }) => {
        if (cancelled) return
        cleanupDemo = mountEmotionIntakePlayground(emotionSc, {
          controlsEl,
          stateEl,
          ctxEl,
          dslEl,
          pushLog,
          showMermaid,
        })
      },
      () => {
        if (!cancelled) stateEl.textContent = "规则模块加载失败，请点 Reset 重试"
      },
    )
    return
  }

  // Complex: RiskOrderFlow (Nominal ADT + Newtype + Mixed Structural Union + Ruleset + Exhaustive Match)
  titleEl.textContent = "RiskOrderFlow (名义 ADT + newtype + 混合 Union + 规则引擎)"
  descEl.textContent =
    "切换不同 RiskInput（ADT / newtype / 结构对象 / 字面量），观察 ruleset 模式匹配与 match 穷尽路由。"
  dslEl.textContent = riskSc
  showMermaid(riskMmd)

  const riskPresets: Record<string, RiskInput> = {
    low: RiskLevel.Low,
    medium: RiskLevel.Medium("velocity_check"),
    high92: RiskLevel.High(92),
    manualObj: { manualFlag: true },
    bypass: "bypass",
    orderId: OrderId("ord_vip_88"),
  }

  const select = document.createElement("select")
  const riskPresetOptions: Array<[string, string]> = [
    ["low", "RiskLevel.Low (ADT)"],
    ["medium", 'RiskLevel.Medium("velocity_check") (ADT)'],
    ["high92", "RiskLevel.High(92) (ADT where score > 80)"],
    ["manualObj", "{ manualFlag: true } (结构对象)"],
    ["bypass", '"bypass" (字面量)'],
    ["orderId", 'OrderId("ord_vip_88") (newtype)'],
  ]
  for (const [k, label] of riskPresetOptions) {
    const opt = document.createElement("option")
    opt.value = k
    opt.textContent = label
    select.append(opt)
  }

  const amountInput = document.createElement("input")
  amountInput.type = "number"
  amountInput.value = "500"
  amountInput.style.width = "7rem"

  const startRiskActor = () => {
    const chosenRisk = riskPresets[select.value] ?? RiskLevel.Low
    const machine = implementRiskOrderFlow({
      actions: {
        notifyReviewer: (reason) => pushLog(`action: notifyReviewer("${reason}")`),
        recordReject: (reason) => pushLog(`action: recordReject("${reason}")`),
      },
    })
    // Seed this demo from a fresh idle snapshot until the DSL supports machine input.
    const initial = machine.getInitialSnapshot()
    const preset = machine.resolveState({
      value: initial.value,
      context: { ...initial.context, risk: chosenRisk },
    })
    const actorWithRisk = restoreActor(machine, machine.getPersistedSnapshot(preset))
    actorWithRisk.subscribe(renderSnapshot)
    actorWithRisk.start()
    return actorWithRisk
  }

  let riskActor = startRiskActor()
  cleanupDemo = () => riskActor.stop()
  select.addEventListener("change", () => {
    pushLog(`preset risk -> ${select.value}`)
    riskActor.stop()
    riskActor = startRiskActor()
  })

  const cfgRow = document.createElement("div")
  cfgRow.className = "btn-row"
  cfgRow.append(select, amountInput)

  controlsEl.append(
    cfgRow,
    makeButtonRow([
      [
        "SUBMIT",
        () => {
          const amount = Number(amountInput.value) || 0
          pushLog(`send SUBMIT({ amount: ${amount}, currency: "CNY" })`)
          riskActor.send({ type: "SUBMIT", money: { amount, currency: "CNY" } })
        },
      ],
      [
        "APPROVE",
        () => {
          pushLog("send APPROVE")
          riskActor.send({ type: "APPROVE" })
        },
      ],
      [
        "CANCEL",
        () => {
          pushLog("send CANCEL")
          riskActor.send({ type: "CANCEL" })
        },
      ],
    ]),
  )
}

function mountCheckout() {
  const template = document.querySelector<HTMLTemplateElement>("#checkout-form")!
  controlsEl.append(template.content.cloneNode(true))
  const form = controlsEl.querySelector("form")!
  const orderInput = form.querySelector<HTMLInputElement>("[name=orderId]")!
  const amountInput = form.querySelector<HTMLInputElement>("[name=amount]")!
  const detail = document.createElement("output")
  detail.className = "checkout-detail"
  const actions = document.createElement("div")
  // 每次状态切换都替换按钮，避免双击的第二次点击触发原位的新操作。
  actions.addEventListener(
    "click",
    (event) => {
      if (event.detail > 1) event.stopPropagation()
    },
    { capture: true },
  )
  controlsEl.append(detail, actions)

  function startOrder() {
    const orderId = orderInput.value.trim()
    const amount = amountInput.valueAsNumber
    pushLog(`@stateclause/npm-example · Checkout(${orderId}, ${amount})`)
    const checkout = createCheckout({ orderId, amount }, pushLog)
    const { actor } = checkout
    function send(type: "APPROVE" | "DECLINE" | "SWITCH" | "CLOSE") {
      pushLog(`send ${type}`)
      actor.send({ type })
    }
    actor.subscribe((snapshot) => {
      renderSnapshot(snapshot)
      const buttons: Array<[string, () => void]> = []
      if (snapshot.matches("Review")) {
        const review = snapshot.getInputs()["Checkout.Review"]
        detail.textContent = `待审核 · getInputs()["Checkout.Review"].amount = ${review?.amount}`
        buttons.push(
          ["通过 APPROVE", () => send("APPROVE")],
          ["拒绝 DECLINE", () => send("DECLINE")],
        )
      } else if (snapshot.matches("Settled")) {
        const receipt: string = snapshot.context.receipt
        detail.textContent = `已收款 · ${snapshot.context.channel} · ${receipt}（where receipt: string）`
        pushLog(`assign · 同时写入 receipt = ${receipt} 和 channel = ${snapshot.context.channel}`)
        buttons.push(["完成订单 CLOSE", () => send("CLOSE")])
      } else if (snapshot.status === "done") {
        detail.textContent = `终态输出 · output = ${JSON.stringify(snapshot.output)}`
      } else if (checkout.pending) {
        const { channel, complete } = checkout.pending
        detail.textContent = `PaymentFlow · ${channel} 等待扣款`
        if (snapshot.matches("Primary")) buttons.push(["切换备用 SWITCH", () => send("SWITCH")])
        buttons.push(["完成模拟扣款", complete])
      }
      actions.replaceChildren(makeButtonRow(buttons))
    })
    actor.start()
    return actor
  }

  let current = startOrder()
  form.addEventListener("submit", (event) => {
    event.preventDefault()
    current.stop()
    current = startOrder()
  })
  return () => current.stop()
}

function makeButtonRow(items: Array<[string, () => void]>): HTMLDivElement {
  const row = document.createElement("div")
  row.className = "btn-row"
  for (const [label, onClick] of items) {
    const btn = document.createElement("button")
    btn.type = "button"
    btn.textContent = label
    btn.addEventListener("click", onClick)
    row.append(btn)
  }
  return row
}

function followLocation() {
  const tab = tabs.find((item) => item.hash === location.hash)
  const key = (tab?.dataset.demo ?? "traffic") as DemoKey
  if (key !== activeKey) {
    mountDemo(key)
    document.title =
      (key === "harbor" ? "雾港回声" : titleEl.textContent) + " · StateClause Playground"
    window.scrollTo(0, 0)
  }
}
document.addEventListener("click", (event) => {
  if (event.target instanceof Element && !event.target.closest("#more-demos summary"))
    more.open = false
})
document.addEventListener("focusin", (event) => {
  if (event.target instanceof Node && !more.contains(event.target)) more.open = false
})
more.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    more.open = false
    more.querySelector("summary")?.focus()
  }
})
// A page in the back-forward cache can retain the pending checkout and its fibers.
window.addEventListener("pagehide", () => {
  if (activeKey === "effect") cleanupDemo?.()
})
window.addEventListener("pageshow", (event) => {
  if (event.persisted && activeKey === "effect") mountDemo(activeKey)
})
window.addEventListener("hashchange", followLocation)
resetBtn.addEventListener("click", () => mountDemo(activeKey))
followLocation()

// Check the greeting endpoint from the Playground
const form = document.querySelector<HTMLFormElement>("#greeting-form")
const input = document.querySelector<HTMLInputElement>("#name")
const result = document.querySelector<HTMLParagraphElement>("#greeting-status")
const submitBtn = form?.querySelector<HTMLButtonElement>("button")

if (form && input && result && submitBtn) {
  form.addEventListener("submit", (event) => {
    event.preventDefault()
    if (submitBtn.disabled) return
    submitBtn.disabled = true
    result.textContent = "Sending…"
    const name = normalizeLabel(input.value)
    if (!name || Array.from(name).length > maxLabelLength) {
      result.textContent = "Enter a name of 1–60 characters."
      submitBtn.disabled = false
      return
    }
    const query = new URLSearchParams({ name })
    void fetch(`${greetingPath}?${query.toString()}`, { signal: AbortSignal.timeout(5000) })
      .then((r) => r.json().then((body) => ({ ok: r.ok, status: r.status, body })))
      .then(({ ok, status, body }) => {
        const greeting = parseGreetingResponse(body)
        if (
          (ok && greeting.kind === "greeting") ||
          (status === 400 && greeting.kind === "invalid-name")
        ) {
          result.textContent = greeting.message
        } else {
          result.textContent = "Unexpected HTTP response."
        }
      })
      .catch(() => {
        result.textContent = "The server did not respond as expected. Try again."
      })
      .finally(() => {
        submitBtn.disabled = false
      })
  })
}
