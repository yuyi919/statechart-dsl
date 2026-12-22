/**
 * 浏览器端 Mermaid 渲染封装。
 *
 * - `mermaid` 通过动态 `import()` 按需加载，模块级缓存 promise，切换 demo 不会重复加载。
 * - `initialize()` 只跑一次；每次渲染使用唯一 id，避免同一页面里 svg id 冲突。
 * - 渲染失败（语法错误、加载失败）时不抛异常：容器内显示错误信息 + 源码文本回退。
 */

type MermaidApi = (typeof import("mermaid"))["default"]

let mermaidPromise: Promise<MermaidApi> | undefined
let renderToken = 0

function loadMermaid(): Promise<MermaidApi> {
  mermaidPromise ??= import("mermaid")
    .then((mod) => {
      const mermaid = mod.default
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict" })
      return mermaid
    })
    .catch((error: unknown) => {
      // 允许下次切换 demo 时重新尝试加载。
      mermaidPromise = undefined
      throw error
    })
  return mermaidPromise
}

function showFailure(container: HTMLElement, source: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  const box = document.createElement("div")
  box.className = "mermaid-error"
  box.setAttribute("role", "alert")
  box.textContent = `Mermaid 渲染失败：${message}`
  const fallback = document.createElement("pre")
  fallback.className = "code-view"
  fallback.textContent = source
  container.replaceChildren(box, fallback)
}

/** State IDs are supplied by Mermaid. Unknown or compound values leave the diagram unmarked. */
export function highlightState(container: HTMLElement, value: unknown) {
  const id = typeof value === "string" ? value : ""
  container.dataset.current = id
  for (const node of container.querySelectorAll(".node[data-id]")) {
    node.toggleAttribute("data-current", node.getAttribute("data-id") === id)
  }
}

function addDiagramControls(container: HTMLElement) {
  const svg = container.querySelector("svg")
  if (!svg) return
  const viewport = document.createElement("div")
  viewport.className = "diagram-viewport"
  viewport.tabIndex = 0
  viewport.setAttribute("role", "region")
  viewport.setAttribute("aria-label", "状态图")
  viewport.append(svg)
  const zoom = document.createElement("button")
  zoom.type = "button"
  zoom.className = "diagram-scale"
  zoom.textContent = "查看原图"
  zoom.onclick = () => {
    const actual = viewport.classList.toggle("actual-size")
    zoom.textContent = actual ? "适应宽度" : "查看原图"
    svg.style.width = actual ? `${svg.viewBox.baseVal.width}px` : "100%"
    if (!actual) {
      viewport.scrollTo(0, 0)
      return
    }
    // Pan inside the image only. Do not scroll the page or steal keyboard focus.
    const node = viewport.querySelector("[data-current]")?.getBoundingClientRect()
    if (!node) return
    const box = viewport.getBoundingClientRect()
    viewport.scrollBy(
      node.x - box.x + (node.width - box.width) / 2,
      node.y - box.y + (node.height - box.height) / 2,
    )
  }
  container.append(zoom, viewport)
  highlightState(container, container.dataset.current)
}

/** 把 `source`（stateDiagram-v2 文本）渲染成 SVG 写入 `container`；失败时显示错误 + 源码回退。 */
export async function renderMermaid(
  container: HTMLElement,
  sourceEl: HTMLElement,
  diagram: string | Promise<string>,
): Promise<void> {
  const token = ++renderToken
  container.replaceChildren()
  sourceEl.textContent = ""
  let source = ""
  try {
    source = await diagram
    if (token !== renderToken) return
    sourceEl.textContent = source
    const mermaid = await loadMermaid()
    const { svg, bindFunctions } = await mermaid.render(`mermaid-diagram-${token}`, source)
    // 期间又发生了新的渲染请求：丢弃过期结果，避免旧图覆盖新图。
    if (token !== renderToken) return
    container.innerHTML = svg
    bindFunctions?.(container)
    addDiagramControls(container)
  } catch (error: unknown) {
    if (token !== renderToken) return
    showFailure(container, source, error)
  }
}
