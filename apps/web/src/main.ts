import "./style.css"
import { greetingPath, parseGreetingResponse } from "@starter/contract"
import { maxLabelLength, normalizeLabel } from "@starter/shared"
import { createActor, fromPromise, type AnyActorRef } from "xstate"

import { mountEmotionIntakePlayground } from "./emotion-playground"
import { renderMermaid } from "./mermaid-view"

import { trafficLightMachine } from "./generated/traffic-light.machine.js"
import { checkoutFlowMachine } from "./generated/checkout-flow.machine.js"
import { orderFlowMachine } from "./generated/order-flow.machine.js"
import {
  OrderId,
  RiskLevel,
  riskOrderFlowMachine,
  type RiskInput,
} from "./generated/risk-order-flow.machine.js"

import trafficSc from "../statecharts/traffic-light.sc?raw"
import checkoutSc from "../statecharts/checkout-parallel.sc?raw"
import orderSc from "../statecharts/order-flow.sc?raw"
import riskSc from "../statecharts/risk-order.sc?raw"
import emotionSc from "../statecharts/emotion-intake.sc?raw"

import trafficMmd from "./generated/traffic-light.mmd?raw"
import checkoutMmd from "./generated/checkout-flow.mmd?raw"
import orderMmd from "./generated/order-flow.mmd?raw"
import riskMmd from "./generated/risk-order-flow.mmd?raw"
import emotionMmd from "./generated/emotion-intake-engine.mmd?raw"

type DemoKey = "traffic" | "parallel" | "order" | "risk" | "emotion"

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
const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("#demo-tabs button"))

let activeKey: DemoKey = "traffic"
let currentActor: AnyActorRef | null = null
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

function showMermaid(source: string) {
  mmdEl.textContent = source
  void renderMermaid(diagramEl, source)
}

function renderSnapshot(actor: AnyActorRef) {
  const snap = actor.getSnapshot()
  stateEl.textContent = typeof snap.value === "string" ? snap.value : JSON.stringify(snap.value)
  ctxEl.textContent = JSON.stringify(snap.context ?? {}, null, 2)
}

function mountDemo(key: DemoKey) {
  activeKey = key
  cleanupDemo?.()
  cleanupDemo = null
  currentActor?.stop()
  currentActor = null
  logs = []
  logEl.innerHTML = ""
  controlsEl.innerHTML = ""

  for (const btn of tabButtons) {
    btn.classList.toggle("active", btn.dataset.demo === key)
  }

  if (key === "traffic") {
    titleEl.textContent = "1. TrafficLight (简单)"
    descEl.textContent = "定时 after 自动切灯 + 手动 NEXT / EMERGENCY / RESUME 转移。"
    dslEl.textContent = trafficSc
    showMermaid(trafficMmd)

    const machine = trafficLightMachine.provide({
      actions: {
        logTransition: (_ctx, params) => pushLog(`action: logTransition("${params.note}")`),
      },
    })
    const actor = createActor(machine)
    actor.subscribe(() => renderSnapshot(actor))
    actor.start()
    currentActor = actor
    renderSnapshot(actor)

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
    titleEl.textContent = "2. CheckoutFlow (并行状态)"
    descEl.textContent = "parallel active 内包含 payment 与 shipping 两个独立正交 region。"
    dslEl.textContent = checkoutSc
    showMermaid(checkoutMmd)

    const actor = createActor(checkoutFlowMachine)
    actor.subscribe(() => renderSnapshot(actor))
    actor.start()
    currentActor = actor
    renderSnapshot(actor)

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
    titleEl.textContent = "3. OrderFlow (异步 Invoke + 重试 + 超时)"
    descEl.textContent =
      "高额订单 (>= 1000) 进入审批并带 15s after 超时；扣款通过 invoke Actor 执行并支持重试。"
    dslEl.textContent = orderSc
    showMermaid(orderMmd)

    let shouldFail = false
    let retries = 0

    const machine = orderFlowMachine.provide({
      guards: {
        isHighValue: (_ctx, params) => params.amount >= 1000,
        canRetry: () => retries < 2,
      },
      actions: {
        logStart: () => pushLog("entry: logStart (charging)"),
        incRetry: () => {
          retries += 1
          pushLog(`action: incRetry (count=${retries})`)
        },
        recordError: (_ctx, params) => pushLog(`action: recordError("${String(params.reason)}")`),
        notifyUser: (_ctx, params) => pushLog(`action: notifyUser("${params.msg}")`),
      },
      actors: {
        chargeCard: fromPromise(async ({ input }) => {
          pushLog(`invoke: chargeCard(${input.orderId})...`)
          await new Promise((r) => setTimeout(r, 500))
          if (shouldFail) throw new Error("card_declined")
          return `tx_${input.orderId}`
        }),
      },
    })

    const actor = createActor(machine)
    actor.subscribe(() => renderSnapshot(actor))
    actor.start()
    currentActor = actor
    renderSnapshot(actor)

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
    failLabel.textContent = "模拟扣款失败（触发 onError 重试）"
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

  if (key === "emotion") {
    titleEl.textContent = "5. EmotionIntake (LLM 动态规则 + 零 eval 热替换)"
    descEl.textContent =
      "基于 @starter/statechart-compiler/browser，支持前端直接编辑或由 OpenAI/MiniMax 动态改写 .sc，Langium 校验失败自动回传修复，通过后热替换并展示规则 Trace。"
    dslEl.textContent = emotionSc
    showMermaid(emotionMmd)
    cleanupDemo = mountEmotionIntakePlayground(emotionSc, {
      controlsEl,
      stateEl,
      ctxEl,
      dslEl,
      pushLog,
      showMermaid,
    })
    return
  }

  // Complex: RiskOrderFlow (Nominal ADT + Newtype + Mixed Structural Union + Ruleset + Exhaustive Match)
  titleEl.textContent = "4. RiskOrderFlow (名义 ADT + newtype + 混合 Union + 规则引擎)"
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
    currentActor?.stop()
    const chosenRisk = riskPresets[select.value] ?? RiskLevel.Low
    const machine = riskOrderFlowMachine.provide({
      actions: {
        notifyReviewer: (_ctx, params) => pushLog(`action: notifyReviewer("${params.reason}")`),
        recordReject: (_ctx, params) => pushLog(`action: recordReject("${params.reason}")`),
      },
    })
    const actor = createActor(machine)
    const actorWithRisk = createActor(
      riskOrderFlowMachine.provide({
        actions: {
          notifyReviewer: (_ctx, params) => pushLog(`action: notifyReviewer("${params.reason}")`),
          recordReject: (_ctx, params) => pushLog(`action: recordReject("${params.reason}")`),
        },
      }),
    )
    actorWithRisk.subscribe(() => renderSnapshot(actorWithRisk))
    actorWithRisk.start()
    // Apply chosen risk directly on context for playground inspection
    ;(actorWithRisk.getSnapshot().context as { risk: RiskInput }).risk = chosenRisk
    currentActor = actorWithRisk
    renderSnapshot(actorWithRisk)
    actor.stop()
  }

  select.addEventListener("change", () => {
    pushLog(`preset risk -> ${select.value}`)
    startRiskActor()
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
          currentActor?.send({ type: "SUBMIT", money: { amount, currency: "CNY" } })
        },
      ],
      [
        "APPROVE",
        () => {
          pushLog("send APPROVE")
          currentActor?.send({ type: "APPROVE" })
        },
      ],
      [
        "CANCEL",
        () => {
          pushLog("send CANCEL")
          currentActor?.send({ type: "CANCEL" })
        },
      ],
    ]),
  )

  startRiskActor()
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

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    const key = btn.dataset.demo as DemoKey | undefined
    if (key) mountDemo(key)
  })
}

resetBtn.addEventListener("click", () => mountDemo(activeKey))
mountDemo("traffic")

// Starter live API greeting (preserves template health check)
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
