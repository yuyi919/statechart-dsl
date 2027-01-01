import type { Evaluation, Stimulus } from "./stimulus.js"
import { displayValue, renderTrace } from "./trace.js"

interface PanelHost {
  readonly stateEl: HTMLElement
  readonly ctxEl: HTMLPreElement
  readonly pushLog: (entry: string) => void
  readonly highlight?: (value: unknown) => void
}

interface StimulusPreset {
  readonly label: string
  readonly kind: string
  readonly intensity: number
  readonly trust: number
  readonly fatigue: number
  readonly tone: "neutral" | "warm" | "harsh75" | "harsh90"
}

const STIMULUS_PRESETS: readonly StimulusPreset[] = [
  {
    label: "侮辱 · 高强度",
    kind: "insult",
    intensity: 85,
    trust: 25,
    fatigue: 70,
    tone: "harsh75",
  },
  {
    label: "严厉语气覆写",
    kind: "delay",
    intensity: 50,
    trust: 45,
    fatigue: 40,
    tone: "harsh90",
  },
  {
    label: "真诚赞美",
    kind: "praise",
    intensity: 60,
    trust: 75,
    fatigue: 30,
    tone: "warm",
  },
  {
    label: "诚恳道歉",
    kind: "apology",
    intensity: 45,
    trust: 50,
    fatigue: 45,
    tone: "neutral",
  },
]

function numberField(name: string, initial: number) {
  const input = document.createElement("input")
  input.type = "number"
  input.value = String(initial)
  input.min = "0"
  input.max = "100"
  input.title = name + " (0-100)"
  input.style.width = "5.5rem"
  return input
}

export function createStimulusPanel(host: PanelHost, signal: AbortSignal) {
  const lastAction = document.createElement("code")
  const recordAction = (call: string) => {
    lastAction.textContent = `宿主动作 · ${call}`
    host.pushLog(call)
  }
  const stimBox = document.createElement("div")
  stimBox.className = "emotion-section"

  const stimTitle = document.createElement("span")
  stimTitle.className = "label"
  stimTitle.textContent = "1. 发送刺激事件"
  stimBox.append(stimTitle)

  const presetRow = document.createElement("div")
  presetRow.className = "btn-row"

  const kindSelect = document.createElement("select")
  for (const k of ["insult", "threat", "delay", "praise", "apology", "neutral"]) {
    const opt = document.createElement("option")
    opt.value = k
    opt.textContent = `kind: ${k}`
    kindSelect.append(opt)
  }

  const toneSelect = document.createElement("select")
  for (const [val, label] of [
    ["neutral", "Tone: Neutral"],
    ["warm", "Tone: Warm"],
    ["harsh75", "Tone: Harsh(75)"],
    ["harsh90", "Tone: Harsh(90)"],
  ] as const) {
    const opt = document.createElement("option")
    opt.value = val
    opt.textContent = label
    toneSelect.append(opt)
  }

  const intensityInput = numberField("intensity", 85)
  const trustInput = numberField("trust", 25)
  const fatigueInput = numberField("fatigue", 70)
  const evalBtn = document.createElement("button")
  evalBtn.type = "button"
  evalBtn.textContent = "评估当前刺激"

  const coolBtn = document.createElement("button")
  coolBtn.type = "button"
  coolBtn.textContent = "冷却 · COOL_DOWN"
  coolBtn.className = "ghost"
  coolBtn.disabled = true

  const inputRow = document.createElement("div")
  inputRow.className = "btn-row"
  inputRow.append(
    kindSelect,
    toneSelect,
    labeledInline("强度", intensityInput),
    labeledInline("信任", trustInput),
    labeledInline("疲劳", fatigueInput),
    evalBtn,
    coolBtn,
  )

  const evaluationStatus = document.createElement("div")
  evaluationStatus.setAttribute("role", "status")
  const traceBox = document.createElement("div")
  traceBox.className = "trace-box"

  stimBox.append(presetRow, inputRow, evaluationStatus, lastAction, traceBox)

  function beginEvaluation(): Stimulus {
    clearAction()
    return {
      kind: kindSelect.value,
      intensity: Number(intensityInput.value) || 0,
      trust: Number(trustInput.value) || 0,
      fatigue: Number(fatigueInput.value) || 0,
      tone: toneSelect.value,
    }
  }

  function clearAction() {
    lastAction.textContent = ""
  }

  function reset() {
    clearAction()
    traceBox.replaceChildren()
    evaluationStatus.textContent = ""
    coolBtn.disabled = true
  }

  function snapshot(state: unknown, context: unknown, canCool: boolean) {
    host.stateEl.textContent = displayValue(state)
    host.highlight?.(state)
    host.ctxEl.textContent = JSON.stringify(context, null, 2)
    coolBtn.disabled = !canCool
  }

  function showError(message: string, log = message) {
    evaluationStatus.className = "diag-error"
    evaluationStatus.textContent = message
    host.pushLog(log)
  }

  function show(result: Evaluation) {
    if (result.kind === "denied") {
      traceBox.replaceChildren()
      showError("validProfile 未放行。信任与疲劳应在 0–100 之间。")
      return
    }
    if (result.kind === "failed") {
      const reason = result.reason ?? "规则求值失败"
      const failure = `v${result.version} 求值失败`
      host.stateEl.textContent = failure
      host.ctxEl.textContent = ""
      traceBox.replaceChildren()

      showError(
        `${failure} · ${reason}。请调整输入后重新评估，或修改规则。`,
        `${failure} · ${reason}`,
      )
      return
    }
    const { version, report } = result
    evaluationStatus.className = "diag-ok"
    const skipped = Object.entries(report.skipped).map(
      ([name, reason]) => name + "（需要 " + reason.expected.join(" | ") + "）",
    )
    evaluationStatus.textContent =
      `v${version} 求值成功` + (skipped.length ? " · 跳过 " + skipped.join("、") : "")

    host.pushLog(`STIMULUS · ${displayValue(result.from)} → ${displayValue(result.state)}`)
    renderTrace(traceBox, host.ctxEl, result)
  }

  function listen(evaluate: (label: string) => void, cool: () => void) {
    for (const preset of STIMULUS_PRESETS) {
      const btn = document.createElement("button")
      btn.type = "button"
      btn.className = "ghost"
      btn.textContent = preset.label
      btn.addEventListener(
        "click",
        () => {
          kindSelect.value = preset.kind
          intensityInput.value = String(preset.intensity)
          trustInput.value = String(preset.trust)
          fatigueInput.value = String(preset.fatigue)
          toneSelect.value = preset.tone

          evaluate(`触发预设刺激：${preset.label}`)
        },
        { signal },
      )
      presetRow.append(btn)
    }
    evalBtn.addEventListener(
      "click",
      () => {
        evaluate(`评估刺激：kind=${kindSelect.value}, intensity=${intensityInput.value}`)
      },
      { signal },
    )
    coolBtn.addEventListener("click", cool, { signal })
  }

  return {
    element: stimBox,
    beginEvaluation,
    listen,
    show,
    showError,
    observer: {
      recordAction,
      reset,
      snapshot,
      error: (version: number, error: unknown) =>
        showError(`v${version} Actor 运行失败 · ${String(error)}`),
    },
  }
}

function labeledInline(labelText: string, input: HTMLElement): HTMLLabelElement {
  const wrap = document.createElement("label")
  wrap.className = "inline-field"
  const span = document.createElement("span")
  span.textContent = labelText
  wrap.append(span, input)
  return wrap
}
