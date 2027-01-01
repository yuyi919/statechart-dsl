import type { LiveDiagnostic, LiveMachineStoreSnapshot } from "@stateclause/compiler/browser"

export function createSourceEditor(initialSource: string, signal: AbortSignal) {
  const editorBox = document.createElement("div")
  editorBox.className = "emotion-section"

  const editorHead = document.createElement("div")
  editorHead.className = "panel-head"
  const editorLabel = document.createElement("span")
  editorLabel.className = "label"
  editorLabel.textContent = "2. 编辑 .sc 并重启 Actor"
  const versionBadge = document.createElement("span")
  versionBadge.className = "tag"
  versionBadge.textContent = "loading..."
  editorHead.append(editorLabel, versionBadge)

  const editorArea = document.createElement("textarea")
  editorArea.className = "dsl-editor"
  editorArea.setAttribute("aria-label", "StateClause 机器源码")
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

  function updateVersion(snap: LiveMachineStoreSnapshot) {
    versionBadge.textContent = snap.current
      ? `v${snap.current.version} · 可回滚 ${snap.historyDepth} 步`
      : "未加载"
    rollbackBtn.disabled = applyBtn.disabled || snap.historyDepth === 0
  }

  function listen(apply: (source: string) => void, rollback: () => void) {
    applyBtn.addEventListener("click", () => apply(editorArea.value), { signal })
    rollbackBtn.addEventListener("click", rollback, { signal })
  }

  return {
    element: editorBox,
    listen,
    renderDiagnostics,
    updateVersion,
    source: () => editorArea.value,
    replace(source: string) {
      editorArea.value = source
    },
    lock(locked: boolean) {
      applyBtn.disabled = locked
      editorArea.disabled = locked
    },
  }
}
