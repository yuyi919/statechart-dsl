import type { LiveMachineBundle } from "@stateclause/compiler/browser"
import { createSourceEditor } from "./editor.js"
import { createRewritePanel } from "./rewrite.js"
import { createEmotionSession } from "./session.js"
import { createStimulusPanel } from "./stimulus-panel.js"
import { displayValue } from "./trace.js"

export interface EmotionPlaygroundHost {
  readonly controlsEl: HTMLDivElement
  readonly stateEl: HTMLElement
  readonly ctxEl: HTMLPreElement
  readonly dslEl: HTMLPreElement
  readonly pushLog: (entry: string) => void
  readonly showMermaid: (source: string) => void
  readonly highlight?: (value: unknown) => void
}

export function mountEmotionIntakePlayground(
  initialSource: string,
  host: EmotionPlaygroundHost,
): () => void {
  const controller = new AbortController()
  const { signal } = controller

  const panel = createStimulusPanel(host, signal)
  const session = createEmotionSession(panel.observer, signal)
  const editor = createSourceEditor(initialSource, signal)
  const rewrite = createRewritePanel(
    {
      pushLog: (message) => host.pushLog(message),
      source: editor.source,
      install: (candidate, label) => {
        editor.replace(candidate)
        return applyAndRender(candidate, label)
      },
      errors: () => session.snapshot().lastDiagnostics.filter((d) => d.severity === "error"),
      lock: setEditingLocked,
    },
    signal,
  )
  host.controlsEl.append(panel.element, editor.element, rewrite.element)

  function setEditingLocked(locked: boolean) {
    rewrite.lock(locked)
    editor.lock(locked)
    editor.updateVersion(session.snapshot())
  }

  function evaluate(label?: string) {
    if (!session.snapshot().current) return
    if (label) host.pushLog(label)
    const result = session.evaluate(panel.beginEvaluation())
    if (result) panel.show(result)
  }

  panel.listen(evaluate, () => {
    const result = session.cool()
    if (result) host.pushLog(`COOL_DOWN → ${displayValue(result.state)}`)
  })

  function showInstalled(bundle: LiveMachineBundle) {
    host.dslEl.textContent = bundle.source
    try {
      host.showMermaid(bundle.mermaid)
    } catch (error) {
      host.pushLog(`图表渲染失败 · ${String(error)}`)
    }
    evaluate()
  }

  async function applyAndRender(source: string, label: string): Promise<boolean> {
    const startedAt = performance.now()
    const res = await session.apply(source)
    if (!res || signal.aborted) return false
    const elapsedMs = Math.round(performance.now() - startedAt)
    const timeStr = new Date().toLocaleTimeString("zh-CN", { hour12: false })
    editor.updateVersion(session.snapshot())
    if (!res.ok) {
      const currentVer = session.snapshot().current?.version
      const keepText = currentVer ? `当前仍为 v${currentVer}` : "尚未加载有效版本"
      const summary = `❌ ${label} 校验失败（${res.errors.length} 处错误 · ${timeStr}），未热替换，${keepText}`
      editor.renderDiagnostics(res.diagnostics, summary)
      host.pushLog(summary)
      return false
    }
    const warnSuffix = res.warnings.length > 0 ? `，${res.warnings.length} 条警告` : ""
    const summary = `${label} · 已安装 v${res.bundle.version}（${timeStr} · ${elapsedMs}ms${warnSuffix}）`
    editor.renderDiagnostics(res.diagnostics, summary)
    host.pushLog(summary)
    showInstalled(res.bundle)
    return true
  }

  const installSource = async (source: string, label: string) => {
    setEditingLocked(true)
    try {
      await applyAndRender(source, label)
    } catch (error) {
      if (!signal.aborted) panel.showError(`${label} 失败 · ${String(error)}`)
    } finally {
      if (!signal.aborted) setEditingLocked(false)
    }
  }

  editor.listen(
    (source) => void installSource(source, "手动编辑"),
    () => {
      const prev = session.rollback()
      if (!prev) return
      editor.updateVersion(session.snapshot())
      editor.replace(prev.source)
      editor.renderDiagnostics(prev.warnings, `已回滚至 v${prev.version}`)
      host.pushLog(`已回滚至 v${prev.version}`)
      showInstalled(prev)
    },
  )

  void installSource(initialSource, "初始机器加载")
  return () => controller.abort()
}
