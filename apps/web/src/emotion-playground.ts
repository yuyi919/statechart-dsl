import {
  createLiveRuleStore,
  toReasonerFacts,
  type LiveDiagnostic,
  type LiveEvalInput,
  type LiveRuleEvaluation,
  type RuleBundle,
} from "@stateclause/compiler/browser"

export interface EmotionPlaygroundHost {
  readonly controlsEl: HTMLDivElement
  readonly stateEl: HTMLElement
  readonly ctxEl: HTMLPreElement
  readonly dslEl: HTMLPreElement
  readonly pushLog: (entry: string) => void
  readonly showMermaid: (source: string) => void
}

type ProviderKey = "mock" | "openai" | "minimax" | "minimax-cn" | "custom"

interface ProviderPreset {
  readonly label: string
  readonly baseUrl: string
  readonly defaultModel: string
}

const PROVIDER_PRESETS: Record<ProviderKey, ProviderPreset> = {
  mock: {
    label: "离线演示 (Mock LLM 诊断自修复)",
    baseUrl: "",
    defaultModel: "mock-self-heal-v1",
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1-mini",
  },
  minimax: {
    label: "MiniMax Global",
    baseUrl: "https://api.minimax.io/v1",
    defaultModel: "MiniMax-M1",
  },
  "minimax-cn": {
    label: "MiniMax CN",
    baseUrl: "https://api.minimaxi.com/v1",
    defaultModel: "MiniMax-M1",
  },
  custom: {
    label: "自定义 OpenAI 兼容接口",
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "qwen2.5-coder",
  },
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

const TONE_VALUES: Record<string, Record<string, unknown>> = {
  warm: { _adt: "StimulusTone", _tag: "Warm", note: "friendly" },
  harsh75: { _adt: "StimulusTone", _tag: "Harsh", severity: 75 },
  harsh90: { _adt: "StimulusTone", _tag: "Harsh", severity: 90 },
  neutral: { _adt: "StimulusTone", _tag: "Neutral" },
}

function buildToneValue(tone: string): Record<string, unknown> {
  return TONE_VALUES[tone] ?? TONE_VALUES.neutral!
}

function extractScCodeBlock(raw: string): string {
  const fenced = /```(?:statechart|sc|text)?\s*\n([\s\S]*?)```/i.exec(raw)
  return (fenced?.[1] ?? raw).trim()
}

function runMockLlmRewrite(
  currentSource: string,
  instruction: string,
  attempt: number,
  previousErrors: readonly LiveDiagnostic[],
): string {
  // Attempt 1 intentionally injects a cyclic fact if user asks to test self-healing,
  // or applies requested numeric/rule tweak cleanly.
  if (attempt === 1 && /测试修复|自修复|self-heal|bug/i.test(instruction)) {
    return currentSource.replace(
      'isPositive = event.kind == "praise" or event.kind == "apology"',
      "isPositive = facts.loopCheck\n    loopCheck = facts.isPositive",
    )
  }

  let next = currentSource
  if (previousErrors.some((e) => e.message.includes("Cyclic dependency"))) {
    next = next.replace(
      "isPositive = facts.loopCheck\n    loopCheck = facts.isPositive",
      'isPositive = event.kind == "praise" or event.kind == "apology"',
    )
  }

  const boostMatch = /(\d+)/.exec(instruction)
  const targetNum = boostMatch ? Number(boostMatch[1]) : 35
  if (/赞美|praise|安抚|负|降/i.test(instruction)) {
    next = next.replace(
      /\|\s*facts\.isPositive\s*=>\s*-?\d+/,
      `| facts.isPositive => -${Math.abs(targetNum)}`,
    )
  } else {
    next = next.replace(/\|\s*facts\.isHostile\s*=>\s*\d+/, `| facts.isHostile => ${targetNum}`)
  }

  if (/疲劳|fatigue/i.test(instruction)) {
    next = next.replace(
      /ctx\.fatigue\s*>=\s*\d+/,
      `ctx.fatigue >= ${Math.min(95, Math.max(10, targetNum))}`,
    )
  }
  return next
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  currentSource: string,
  instruction: string,
  diagnostics: readonly LiveDiagnostic[],
  signal: AbortSignal,
): Promise<string> {
  const cleanBase = baseUrl.replace(/\/+$/, "")
  const diagText =
    diagnostics.length > 0
      ? `\n上一次生成的 .sc 存在以下 Langium 校验错误，请全部修复：\n${diagnostics
          .map((d) => `- [${d.severity}] line ${d.line}:${d.column} ${d.message}`)
          .join("\n")}`
      : ""

  const response = await fetch(`${cleanBase}/chat/completions`, {
    signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "你是 StateClause (.sc) 规则专家。只返回修改后的完整 .sc 源码（可用 ```sc 代码块包裹），不要省略原有 data/machine/state/match 结构，确保 facts 无环且 match 穷尽。",
        },
        {
          role: "user",
          content: `当前 .sc 源码：\n\`\`\`sc\n${currentSource}\n\`\`\`\n\n请按以下要求调整规则：${instruction}${diagText}`,
        },
      ],
    }),
  })

  if (!response.ok) {
    const errText = await response.text()
    throw new Error(`HTTP ${response.status}: ${errText.slice(0, 200)}`)
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content
  if (!content) {
    throw new Error("LLM 响应为空。")
  }
  return extractScCodeBlock(content)
}

export function mountEmotionIntakePlayground(
  initialSource: string,
  host: EmotionPlaygroundHost,
): () => void {
  const store = createLiveRuleStore({ maxSteps: 10_000 })
  const controller = new AbortController()
  const { signal } = controller

  // --- Stimulus controls ---
  const stimBox = document.createElement("div")
  stimBox.className = "emotion-section"

  const stimTitle = document.createElement("span")
  stimTitle.className = "label"
  stimTitle.textContent = "1. 触发刺激评估 (Stimulus Intake)"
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

  const intensityInput = document.createElement("input")
  intensityInput.type = "number"
  intensityInput.value = "85"
  intensityInput.min = "0"
  intensityInput.max = "100"
  intensityInput.title = "intensity (0-100)"
  intensityInput.style.width = "5.5rem"

  const trustInput = document.createElement("input")
  trustInput.type = "number"
  trustInput.value = "25"
  trustInput.min = "0"
  trustInput.max = "100"
  trustInput.title = "trust (0-100)"
  trustInput.style.width = "5.5rem"

  const fatigueInput = document.createElement("input")
  fatigueInput.type = "number"
  fatigueInput.value = "70"
  fatigueInput.min = "0"
  fatigueInput.max = "100"
  fatigueInput.title = "fatigue (0-100)"
  fatigueInput.style.width = "5.5rem"

  const evalBtn = document.createElement("button")
  evalBtn.type = "button"
  evalBtn.textContent = "评估当前刺激"

  const inputRow = document.createElement("div")
  inputRow.className = "btn-row"
  inputRow.append(
    kindSelect,
    toneSelect,
    labeledInline("强度", intensityInput),
    labeledInline("信任", trustInput),
    labeledInline("疲劳", fatigueInput),
    evalBtn,
  )

  const evaluationStatus = document.createElement("div")
  evaluationStatus.setAttribute("role", "status")
  const traceBox = document.createElement("div")
  traceBox.className = "trace-box"

  stimBox.append(presetRow, inputRow, evaluationStatus, traceBox)

  // --- Live .sc editor + Hot-Reload + Rollback ---
  const editorBox = document.createElement("div")
  editorBox.className = "emotion-section"

  const editorHead = document.createElement("div")
  editorHead.className = "panel-head"
  const editorLabel = document.createElement("span")
  editorLabel.className = "label"
  editorLabel.textContent = "2. 在线编辑 .sc 规则（零 eval 实时热替换）"
  const versionBadge = document.createElement("span")
  versionBadge.className = "tag"
  versionBadge.textContent = "loading..."
  editorHead.append(editorLabel, versionBadge)

  const editorArea = document.createElement("textarea")
  editorArea.className = "dsl-editor"
  editorArea.rows = 12
  editorArea.spellcheck = false
  editorArea.value = initialSource

  const applyBtn = document.createElement("button")
  applyBtn.type = "button"
  applyBtn.textContent = "校验并热替换"

  const rollbackBtn = document.createElement("button")
  rollbackBtn.type = "button"
  rollbackBtn.className = "ghost"
  rollbackBtn.textContent = "一键回滚"
  rollbackBtn.disabled = true

  const editorActions = document.createElement("div")
  editorActions.className = "btn-row"
  editorActions.append(applyBtn, rollbackBtn)

  const diagEl = document.createElement("div")
  diagEl.className = "diag-list"

  editorBox.append(editorHead, editorArea, editorActions, diagEl)

  // --- LLM Dynamic Rule Rewrite ---
  const llmBox = document.createElement("div")
  llmBox.className = "emotion-section"

  const llmLabel = document.createElement("span")
  llmLabel.className = "label"
  llmLabel.textContent = "3. 前端 LLM 动态调规 + Langium 诊断自修复闭环"

  const providerSelect = document.createElement("select")
  for (const [k, preset] of Object.entries(PROVIDER_PRESETS)) {
    const opt = document.createElement("option")
    opt.value = k
    opt.textContent = preset.label
    providerSelect.append(opt)
  }

  const baseUrlInput = document.createElement("input")
  baseUrlInput.type = "text"
  baseUrlInput.placeholder = "Base URL (OpenAI/MiniMax)"
  baseUrlInput.style.flex = "1"

  const modelInput = document.createElement("input")
  modelInput.type = "text"
  modelInput.placeholder = "Model"
  modelInput.value = PROVIDER_PRESETS.mock.defaultModel
  modelInput.style.width = "11rem"

  const apiKeyInput = document.createElement("input")
  apiKeyInput.type = "password"
  apiKeyInput.placeholder = "API Key（离线演示无需填写）"
  apiKeyInput.style.width = "13rem"

  const llmConfigRow = document.createElement("div")
  llmConfigRow.className = "btn-row"
  llmConfigRow.append(providerSelect, modelInput, apiKeyInput)

  const llmUrlRow = document.createElement("div")
  llmUrlRow.className = "btn-row"
  llmUrlRow.append(baseUrlInput)

  const promptInput = document.createElement("input")
  promptInput.type = "text"
  promptInput.style.flex = "1"
  promptInput.value = "把侮辱的唤醒度增量调高到 35，并测试修复自愈流程"
  promptInput.placeholder = "输入自然语言调规指令..."

  const llmRunBtn = document.createElement("button")
  llmRunBtn.type = "button"
  llmRunBtn.textContent = "LLM 改写并热更新"

  const llmPromptRow = document.createElement("div")
  llmPromptRow.className = "btn-row"
  llmPromptRow.append(promptInput, llmRunBtn)

  llmBox.append(llmLabel, llmConfigRow, llmUrlRow, llmPromptRow)

  host.controlsEl.append(stimBox, editorBox, llmBox)

  // --- Helpers ---
  const currentInput = (): Required<LiveEvalInput> => ({
    context: {
      speaker: { _tag: "SpeakerId", value: "user_01" },
      trust: Number(trustInput.value) || 0,
      fatigue: Number(fatigueInput.value) || 0,
      tone: buildToneValue(toneSelect.value),
    },
    event: {
      type: "STIMULUS",
      kind: kindSelect.value,
      intensity: Number(intensityInput.value) || 0,
    },
  })

  const renderDiagnostics = (diagnostics: readonly LiveDiagnostic[], summaryText?: string) => {
    diagEl.innerHTML = ""
    if (summaryText) {
      const banner = document.createElement("div")
      const hasError = diagnostics.some((d) => d.severity === "error")
      banner.className = hasError ? "diag-error" : "diag-ok"
      banner.textContent = summaryText
      diagEl.append(banner)
    }
    if (diagnostics.length === 0) {
      if (!summaryText) {
        const ok = document.createElement("span")
        ok.className = "diag-ok"
        ok.textContent = "Langium 校验通过（0 错误）"
        diagEl.append(ok)
      }
      return
    }
    for (const d of diagnostics) {
      const item = document.createElement("div")
      item.className = d.severity === "error" ? "diag-error" : "diag-warn"
      item.textContent = `[${d.severity.toUpperCase()}] L${d.line}:${d.column} ${d.message}`
      diagEl.append(item)
    }
  }

  const updateVersionUi = () => {
    const snap = store.snapshot()
    versionBadge.textContent = snap.current
      ? `v${snap.current.version} · 可回滚 ${snap.historyDepth} 步`
      : "未加载"
    rollbackBtn.disabled = llmRunBtn.disabled || snap.historyDepth === 0
  }

  const displayValue = (value: unknown) =>
    typeof value === "string" ? value : value == null ? "-" : JSON.stringify(value)

  const renderEvaluation = (bundle: RuleBundle) => {
    const input = currentInput()
    // Evaluation depends on the input. A failure leaves the installed bundle
    // and the editor's validation diagnostics intact.
    const report = bundle.evaluateAll(input)
    if (!report.ok) {
      const reason = report.error ?? "规则求值失败"
      const failure = `v${bundle.version} 求值失败`
      host.stateEl.textContent = failure
      host.ctxEl.textContent = ""
      traceBox.replaceChildren()
      evaluationStatus.className = "diag-error"
      evaluationStatus.textContent = `${failure} · ${reason}。请调整输入后重新评估，或修改规则。`
      host.pushLog(`${failure} · ${reason}`)
      return
    }
    evaluationStatus.className = "diag-ok"
    const all = report.results
    const skipped = Object.entries(report.skipped).map(
      ([name, reason]) => name + "（需要 " + reason.expected.join(" | ") + "）",
    )
    evaluationStatus.textContent =
      `v${bundle.version} 求值成功` + (skipped.length ? " · 跳过 " + skipped.join("、") : "")
    const arousal = all.arousalDelta
    const peak = all.peakIntensity
    const tags = all.tags
    const trigger = all.evaluateTrigger

    const triggerVal = trigger?.value as Record<string, unknown> | undefined
    const triggerLabel =
      triggerVal && typeof triggerVal === "object" && "_tag" in triggerVal
        ? `${displayValue(triggerVal._tag)}${triggerVal.reason ? `(${displayValue(triggerVal.reason)})` : ""}`
        : displayValue(trigger?.value)

    host.stateEl.textContent = triggerLabel
    host.ctxEl.textContent = JSON.stringify(
      {
        input: {
          kind: input.event.kind,
          intensity: input.event.intensity,
          trust: input.context.trust,
          fatigue: input.context.fatigue,
          tone: toneSelect.value,
        },
        arousalDelta: arousal?.value,
        peakIntensity: peak?.value,
        tags: tags?.value,
        emotionTrigger: trigger?.value,
        facts: report.facts,
      },
      null,
      2,
    )

    traceBox.innerHTML = ""
    const summaryRow = document.createElement("div")
    summaryRow.className = "metric-row"
    summaryRow.append(
      makeMetricPill("arousalDelta", displayValue(arousal?.value)),
      makeMetricPill("peakIntensity", displayValue(peak?.value)),
      makeMetricPill("tags", Array.isArray(tags?.value) ? tags.value.join(", ") : "-"),
      makeMetricPill("EmotionTrigger", triggerLabel),
    )
    traceBox.append(summaryRow)

    const traceList = document.createElement("div")
    traceList.className = "trace-list"
    const evalList: Array<LiveRuleEvaluation | undefined> = [arousal, tags, trigger, peak]
    for (const ev of evalList) {
      if (!ev) continue
      const row = document.createElement("div")
      row.className = "trace-item"
      const head = document.createElement("strong")
      head.textContent = `${ev.ruleset} [${ev.strategy}] => ${JSON.stringify(ev.value)}`
      row.append(head)

      const armsUl = document.createElement("ul")
      for (const arm of ev.matchedArms) {
        const li = document.createElement("li")
        const bindKeys = Object.keys(arm.bindings)
        const bindStr = bindKeys.length > 0 ? ` | bindings=${JSON.stringify(arm.bindings)}` : ""
        li.textContent = `${arm.ruleId} (L${arm.sourceLine}${arm.wildcard ? " fallback" : ""}) => ${JSON.stringify(arm.result)}${bindStr}`
        armsUl.append(li)
      }
      row.append(armsUl)
      traceList.append(row)
    }
    traceBox.append(traceList)

    if (trigger) {
      const details = document.createElement("details")
      details.className = "mermaid-source"
      const summary = document.createElement("summary")
      summary.textContent = "查看对齐 @stateclause/reasoner FactBase 的标准化输出"
      const pre = document.createElement("pre")
      pre.className = "code-view"
      try {
        pre.textContent = JSON.stringify(toReasonerFacts(trigger, { subject: "user_01" }), null, 2)
      } catch (error) {
        pre.textContent = `事实导出失败，求值轨迹仍可查看。${error instanceof Error ? error.message : String(error)}`
      }
      details.append(summary, pre)
      traceBox.append(details)
    }
  }

  let applySeq = 0
  const applyAndRender = async (source: string, label: string): Promise<boolean> => {
    const reqId = ++applySeq
    const startedAt = performance.now()
    const res = await store.apply(source)
    if (signal.aborted || reqId !== applySeq) return false
    const elapsedMs = Math.round(performance.now() - startedAt)
    const timeStr = new Date().toLocaleTimeString("zh-CN", { hour12: false })
    updateVersionUi()
    if (!res.ok) {
      const currentVer = store.getCurrent()?.version
      const keepText = currentVer ? `当前仍为 v${currentVer}` : "尚未加载有效版本"
      const summary = `❌ ${label} 校验失败（${res.errors.length} 处错误 · ${timeStr}），未热替换，${keepText}`
      renderDiagnostics(res.diagnostics, summary)
      host.pushLog(summary)
      return false
    }
    const warnSuffix = res.warnings.length > 0 ? `，${res.warnings.length} 条警告` : ""
    const summary = `${label} · 已安装 v${res.bundle.version}（${timeStr} · ${elapsedMs}ms${warnSuffix}）`
    renderDiagnostics(res.diagnostics, summary)
    host.dslEl.textContent = res.bundle.source
    host.showMermaid(res.bundle.mermaid)
    host.pushLog(summary)
    renderEvaluation(res.bundle)
    return true
  }

  for (const preset of STIMULUS_PRESETS) {
    const btn = document.createElement("button")
    btn.type = "button"
    btn.className = "ghost"
    btn.textContent = preset.label
    btn.addEventListener("click", () => {
      kindSelect.value = preset.kind
      intensityInput.value = String(preset.intensity)
      trustInput.value = String(preset.trust)
      fatigueInput.value = String(preset.fatigue)
      toneSelect.value = preset.tone
      const bundle = store.getCurrent()
      if (bundle) {
        host.pushLog(`触发预设刺激：${preset.label}`)
        renderEvaluation(bundle)
      }
    })
    presetRow.append(btn)
  }

  evalBtn.addEventListener("click", () => {
    const bundle = store.getCurrent()
    if (bundle) {
      host.pushLog(`评估刺激：kind=${kindSelect.value}, intensity=${intensityInput.value}`)
      renderEvaluation(bundle)
    }
  })

  applyBtn.addEventListener("click", () => {
    void applyAndRender(editorArea.value, "手动编辑")
  })

  rollbackBtn.addEventListener("click", () => {
    const prev = store.rollback()
    updateVersionUi()
    if (prev) {
      editorArea.value = prev.source
      host.dslEl.textContent = prev.source
      host.showMermaid(prev.mermaid)
      renderDiagnostics(prev.warnings, `已回滚至 v${prev.version}`)
      host.pushLog(`已回滚至 v${prev.version}`)
      renderEvaluation(prev)
    }
  })

  providerSelect.addEventListener("change", () => {
    const key = providerSelect.value as ProviderKey
    const preset = PROVIDER_PRESETS[key]
    baseUrlInput.value = preset.baseUrl
    modelInput.value = preset.defaultModel
  })

  llmRunBtn.addEventListener("click", () => {
    const instruction = promptInput.value.trim()
    if (!instruction) return
    const provider = providerSelect.value as ProviderKey
    const baseUrl = baseUrlInput.value.trim()
    const model = modelInput.value.trim()
    const apiKey = apiKeyInput.value.trim()

    if (
      provider === "custom" &&
      baseUrl.startsWith("http://") &&
      !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseUrl)
    ) {
      host.pushLog("警告：当前自定义端点使用非本地 http:// 明文连接，API Key 存在泄露风险。")
    }

    const setEditingLocked = (locked: boolean) => {
      llmRunBtn.disabled = locked
      applyBtn.disabled = locked
      updateVersionUi()
      editorArea.disabled = locked
    }

    setEditingLocked(true)
    void (async () => {
      try {
        let workingSource = editorArea.value
        let lastErrors: readonly LiveDiagnostic[] = []
        const maxAttempts = 3

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          host.pushLog(`LLM 调规第 ${attempt}/${maxAttempts} 轮 (${provider}:${model})...`)
          const candidate =
            provider === "mock"
              ? runMockLlmRewrite(workingSource, instruction, attempt, lastErrors)
              : await callOpenAiCompatible(
                  baseUrl,
                  apiKey,
                  model,
                  workingSource,
                  instruction,
                  lastErrors,
                  signal,
                )

          if (signal.aborted) return
          editorArea.value = candidate
          const ok = await applyAndRender(candidate, `LLM 第 ${attempt} 轮`)
          if (signal.aborted || ok) return
          workingSource = candidate
          lastErrors = store.snapshot().lastDiagnostics.filter((d) => d.severity === "error")
          host.pushLog(`已将 ${lastErrors.length} 条 Langium 诊断回传 LLM 请求自动修复...`)
        }
        host.pushLog("已达最大重试次数，当前运行规则仍保持上一有效版本。")
      } catch (err) {
        if (signal.aborted) return
        host.pushLog(`LLM 请求失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setEditingLocked(false)
      }
    })()
  })

  // Initial load
  void applyAndRender(initialSource, "初始规则加载")

  return () => {
    controller.abort()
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

function makeMetricPill(name: string, value: string): HTMLDivElement {
  const pill = document.createElement("div")
  pill.className = "metric-pill"
  const k = document.createElement("span")
  k.className = "metric-key"
  k.textContent = name
  const v = document.createElement("code")
  v.textContent = value
  pill.append(k, v)
  return pill
}
