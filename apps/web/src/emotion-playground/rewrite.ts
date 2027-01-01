import type { LiveDiagnostic } from "@stateclause/compiler/browser"
import { runMockLlmRewrite } from "./offline-rewrite.js"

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

function extractScCodeBlock(raw: string): string {
  const fenced = /```(?:statechart|sc|text)?\s*\n([\s\S]*?)```/i.exec(raw)
  return (fenced?.[1] ?? raw).trim()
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

interface RewriteHost {
  readonly pushLog: (entry: string) => void
  readonly source: () => string
  readonly install: (candidate: string, label: string) => Promise<boolean>
  readonly errors: () => readonly LiveDiagnostic[]
  readonly lock: (locked: boolean) => void
}

export function createRewritePanel(host: RewriteHost, signal: AbortSignal) {
  const llmBox = document.createElement("div")
  llmBox.className = "emotion-section"

  const llmLabel = document.createElement("span")
  llmLabel.className = "label"
  llmLabel.textContent = "3. 用 LLM 改写并修复规则"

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

  providerSelect.addEventListener(
    "change",
    () => {
      const key = providerSelect.value as ProviderKey
      const preset = PROVIDER_PRESETS[key]
      baseUrlInput.value = preset.baseUrl
      modelInput.value = preset.defaultModel
    },
    { signal },
  )

  llmRunBtn.addEventListener(
    "click",
    () => {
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

      host.lock(true)
      void (async () => {
        try {
          let workingSource = host.source()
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

            const ok = await host.install(candidate, `LLM 第 ${attempt} 轮`)
            if (signal.aborted || ok) return
            workingSource = candidate

            lastErrors = host.errors()
            host.pushLog(`已将 ${lastErrors.length} 条 Langium 诊断回传 LLM 请求自动修复...`)
          }
          host.pushLog("已达最大重试次数，当前运行规则仍保持上一有效版本。")
        } catch (err) {
          if (signal.aborted) return
          host.pushLog(`LLM 请求失败：${err instanceof Error ? err.message : String(err)}`)
        } finally {
          if (!signal.aborted) host.lock(false)
        }
      })()
    },
    { signal },
  )

  return {
    element: llmBox,
    lock(locked: boolean) {
      llmRunBtn.disabled = locked
    },
  }
}
