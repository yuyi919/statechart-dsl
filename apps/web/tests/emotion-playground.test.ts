// @vitest-environment happy-dom
import { expect, test, vi } from "vite-plus/test"
import source from "../../../examples/models/basics/emotion-intake.sc?raw"
import { mountEmotionIntakePlayground } from "../src/emotion-playground/index.js"

const withScale = (divisor: string) =>
  source.replace("facts {", `facts {\n    scale = 80 / ${divisor}`)

async function mount(showMermaid: (source: string) => void = () => {}, initial = source) {
  const controlsEl = document.createElement("div")
  const stateEl = document.createElement("span")
  const ctxEl = document.createElement("pre")
  const dslEl = document.createElement("pre")
  const logs: string[] = []
  const dispose = mountEmotionIntakePlayground(initial, {
    controlsEl,
    stateEl,
    ctxEl,
    dslEl,
    pushLog: (entry) => logs.push(entry),
    showMermaid,
  })
  const button = (name: string) =>
    [...controlsEl.querySelectorAll("button")].find((b) => b.textContent === name)!
  const version = controlsEl.querySelector(".tag")!
  const editor = controlsEl.querySelector("textarea")!
  const trust = controlsEl.querySelector<HTMLInputElement>('input[title^="trust"]')!
  const diagnostics = controlsEl.querySelector(".diag-list")!
  const trace = controlsEl.querySelector(".trace-box")!
  const rollback = button("一键回滚")
  const retry = button("评估当前刺激")
  const apply = (text: string) => {
    editor.value = text
    button("校验并热替换").click()
  }
  function failed(v: number) {
    expect(version.textContent).toContain(`v${v}`)
    expect(stateEl.textContent).toContain("求值失败")
    expect(ctxEl.textContent).toBe("")
    expect(trace.childElementCount).toBe(0)
    expect(controlsEl.querySelector("code")?.textContent).toBe("")
    expect(controlsEl.querySelector('[role="status"]')?.textContent).toMatch(
      new RegExp(`v${v}.*求值失败.*Division by zero at line \\d+, offset \\d+`),
    )
  }
  await vi.waitFor(() => expect(version.textContent).toContain("v1"))
  expect(JSON.parse(ctxEl.textContent!).input.trust).toBe(25)
  expect(trace.textContent).toContain("arousalDelta#")
  return {
    controlsEl,
    version,
    stateEl,
    status: controlsEl.querySelector('[role="status"]')!,
    editor,
    trust,
    trace,
    diagnostics,
    ctxEl,
    dslEl,
    button,
    retry,
    rollback,
    apply,
    failed,
    dispose,
    logs,
  }
}

test("installation, retry and rollback show only the current evaluation", async ({
  onTestFinished,
}) => {
  const ui = await mount()
  onTestFinished(ui.dispose)
  ui.trust.value = "0"
  const dynamic = withScale("ctx.trust")
  ui.apply(dynamic)
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v2"))
  expect(ui.dslEl.textContent).toBe(dynamic)
  expect(ui.rollback.disabled).toBe(false)
  expect(ui.diagnostics.textContent).toContain("已安装")
  ui.failed(2)
  ui.retry.click()
  ui.failed(2)

  ui.trust.value = "20"
  ui.retry.click()
  expect(JSON.parse(ui.ctxEl.textContent!)).toMatchObject({
    input: { trust: 20 },
    facts: { scale: 4 },
  })
  expect(ui.trace.textContent).toContain("arousalDelta#")
  ui.apply(source)
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v3"))
  ui.trust.value = "0"
  ui.rollback.click()
  ui.failed(2)
  expect(ui.rollback.disabled).toBe(false)
  ui.rollback.click()
  expect(ui.version.textContent).toContain("v1")
  expect(JSON.parse(ui.ctxEl.textContent!).input.trust).toBe(0)
  expect(ui.rollback.disabled).toBe(true)
  expect(ui.trace.textContent).toContain("arousalDelta#")
})

test("a rejected edit retains its diagnostics across preset failures and recovery", async ({
  onTestFinished,
}) => {
  const ui = await mount()
  onTestFinished(ui.dispose)
  ui.apply(withScale("(ctx.trust - 75)"))
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v2"))
  ui.apply(withScale("0"))
  await vi.waitFor(() => expect(ui.diagnostics.textContent).toContain("校验失败"))
  expect(ui.diagnostics.textContent).toContain("Division by zero")
  const rejected = ui.diagnostics.textContent
  ui.button("真诚赞美").click()
  ui.failed(2)
  expect(ui.dslEl.textContent).toBe(withScale("(ctx.trust - 75)"))
  expect(ui.diagnostics.textContent).toBe(rejected)
  ui.button("诚恳道歉").click()
  expect(JSON.parse(ui.ctxEl.textContent!).input.trust).toBe(50)
  expect(ui.diagnostics.textContent).toBe(rejected)
  expect(ui.rollback.disabled).toBe(false)
})

test("an installed mock rewrite that fails evaluation is never retried as a validation error", async ({
  onTestFinished,
}) => {
  const ui = await mount()
  onTestFinished(ui.dispose)
  ui.trust.value = "0"
  ui.editor.value = withScale("ctx.trust")
  ui.button("LLM 改写并热更新").click()
  await vi.waitFor(() => expect(ui.editor.disabled).toBe(false))
  ui.failed(2)
  expect(ui.logs.filter((line) => line.includes("LLM 调规第"))).toHaveLength(2)
  expect(ui.logs.join("\n")).not.toContain("LLM 请求失败")
  ui.rollback.click()
  expect(ui.rollback.disabled).toBe(true)
})

test("an unrelated event table is visibly skipped before its failing fact can run", async ({
  onTestFinished,
}) => {
  const ui = await mount()
  onTestFinished(ui.dispose)
  ui.trust.value = "0"
  ui.apply(
    source.replace(
      "facts {",
      `facts(event: COOL_DOWN) { chilled = 1 / ctx.trust }
  ruleset cooling(event: COOL_DOWN) -> number { _ => facts.chilled }
  facts {`,
    ),
  )
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v2"))
  expect(ui.status.textContent).toContain("v2 求值成功 · 跳过 cooling（需要 COOL_DOWN）")
  expect(ui.trace.textContent).toContain("arousalDelta#")
  expect(ui.trace.textContent).not.toContain("cooling#")
  expect(JSON.parse(ui.ctxEl.textContent!).facts).not.toHaveProperty("chilled")
  ui.rollback.click()
  expect(ui.status.textContent).toBe("v1 求值成功")
})

test("live source controls the Actor, including actions, guard denial, cooling and rollback", async ({
  onTestFinished,
}) => {
  const ui = await mount()
  onTestFinished(ui.dispose)
  expect(ui.stateEl.textContent).toBe("defensive")
  expect(ui.logs.join("\n")).toContain('recordTrigger("intense_hostility")')
  ui.trust.value = "101"
  ui.retry.click()
  expect(ui.stateEl.textContent).toBe("defensive")
  expect(ui.status.textContent).toContain("validProfile")
  expect(ui.controlsEl.querySelector("code")?.textContent).toBe("")
  expect(ui.trace.childElementCount).toBe(0)
  ui.button("冷却 · COOL_DOWN").click()
  expect(ui.stateEl.textContent).toBe("baseline")
  ui.retry.click()
  expect(ui.stateEl.textContent).toBe("baseline")
  expect(ui.status.textContent).toContain("validProfile")
  expect(ui.controlsEl.querySelector("code")?.textContent).toBe("")
  ui.trust.value = "25"
  ui.retry.click()
  expect(ui.stateEl.textContent).toBe("defensive")

  // Edit a transition but keep every rule identical. A rule-only preview
  // would still show the old result and never invoke this host action.
  const changed = source.replace("=> defensive / recordTrigger(reason)", "=> warm / recordPeak(42)")
  ui.apply(changed)
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v2"))
  expect(ui.stateEl.textContent).toBe("warm")
  expect(ui.logs.join("\n")).toContain("recordPeak(42)")
  expect(JSON.parse(ui.ctxEl.textContent!).emotionTrigger._tag).toBe("Hostility")
  ui.apply("// no executable policy")
  await vi.waitFor(() => expect(ui.diagnostics.textContent).toContain("当前仍为 v2"))
  expect(ui.stateEl.textContent).toBe("warm")
  ui.button("冷却 · COOL_DOWN").click()
  expect(ui.stateEl.textContent).toBe("baseline")
  ui.retry.click()
  expect(ui.stateEl.textContent).toBe("warm")
  ui.rollback.click()
  expect(ui.stateEl.textContent).toBe("defensive")
  expect(ui.version.textContent).toContain("v1")
})

test("failed edits preserve active timers, replacement and disposal cancel them", async ({
  onTestFinished,
}) => {
  const ui = await mount()
  onTestFinished(() => {
    ui.dispose()
    vi.useRealTimers()
  })
  vi.useFakeTimers()
  const timed = source.replace(
    "state defensive {",
    "state defensive { after 10s -> baseline / recordPeak(77)",
  )
  const signals = () => ui.logs.filter((line) => line === "recordPeak(77)")
  ui.apply(timed)
  expect(ui.editor.disabled).toBe(true)
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v2"))
  expect(ui.editor.disabled).toBe(false)
  expect(ui.stateEl.textContent).toBe("defensive")
  ui.apply("// rejected")
  expect(ui.rollback.disabled).toBe(true)
  await vi.waitFor(() => expect(ui.diagnostics.textContent).toContain("校验失败"))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(ui.stateEl.textContent).toBe("baseline")
  expect(signals()).toHaveLength(1)
  ui.retry.click()
  expect(ui.stateEl.textContent).toBe("defensive")
  ui.rollback.click()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(ui.stateEl.textContent).toBe("defensive")
  expect(signals()).toHaveLength(1)
  ui.apply(timed)
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v3"))
  ui.apply(source)
  await vi.waitFor(() => expect(ui.version.textContent).toContain("v4"))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(signals()).toHaveLength(1)
  ui.rollback.click()
  expect(ui.version.textContent).toContain("v3")
  ui.dispose()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(signals()).toHaveLength(1)
})

test("disposing ignores late rewrites and disconnects the old controls", async ({
  onTestFinished,
}) => {
  const ui = await mount()
  onTestFinished(() => {
    ui.dispose()
    vi.unstubAllGlobals()
  })
  let signal: AbortSignal | null | undefined
  let finish!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => {
    finish = resolve
  })
  const request = vi.fn((_url: string, options: RequestInit) => {
    signal = options.signal
    return pending
  })
  vi.stubGlobal("fetch", request)
  const provider = ui.controlsEl.querySelector<HTMLOptionElement>('option[value="custom"]')!
    .parentElement as HTMLSelectElement
  provider.value = "custom"
  provider.dispatchEvent(new Event("change"))
  const rewrite = ui.button("LLM 改写并热更新")
  rewrite.click()
  expect(request).toHaveBeenCalledTimes(1)
  expect(signal?.aborted).toBe(false)
  expect(ui.editor.disabled).toBe(true)
  ui.dispose()
  expect(signal?.aborted).toBe(true)
  const logs = [...ui.logs]
  finish(Response.json({ choices: [{ message: { content: withScale("2") } }] }))
  // A provider may ignore cancellation. Let the pending response settle.
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(ui.editor.value).toBe(source)
  expect(ui.version.textContent).toContain("v1")
  ui.retry.click()
  ui.button("真诚赞美").click()
  rewrite.click()
  expect(request).toHaveBeenCalledTimes(1)
  expect(ui.logs).toEqual(logs)
})

test("a broken diagram cannot leave the actor behind a committed or rolled-back version", async ({
  onTestFinished,
}) => {
  let diagrams = 0
  const ui = await mount(() => {
    if (++diagrams > 1) throw new Error("diagram unavailable")
  })
  onTestFinished(ui.dispose)
  const changed = source.replace("=> defensive / recordTrigger(reason)", "=> warm / recordPeak(42)")
  ui.apply(changed)
  await vi.waitFor(() => expect(ui.editor.disabled).toBe(false))
  expect(ui.version.textContent).toContain("v2")
  expect(ui.stateEl.textContent).toBe("warm")
  expect(ui.logs.filter((line) => line === "recordPeak(42)")).toHaveLength(1)
  expect(ui.logs.join("\n")).toContain("diagram unavailable")
  ui.rollback.click()
  expect(ui.version.textContent).toContain("v1")
  expect(ui.stateEl.textContent).toBe("defensive")
  expect(ui.logs.filter((line) => line === 'recordTrigger("intense_hostility")')).toHaveLength(2)
  expect(diagrams).toBe(3)
})

test("a stale rollback click without history cannot reset the running actor or timer", async ({
  onTestFinished,
}) => {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const timed = source.replace(
    "state defensive {",
    "state defensive { after 10s -> baseline / recordPeak(77)",
  )
  const ui = await mount(undefined, timed)
  onTestFinished(ui.dispose)
  await vi.advanceTimersByTimeAsync(6_000)
  expect(ui.stateEl.textContent).toBe("defensive")
  expect(ui.rollback.disabled).toBe(true)
  const before = [...ui.logs]
  ui.rollback.disabled = false
  ui.rollback.click()
  expect(ui.logs).toEqual(before)
  await vi.advanceTimersByTimeAsync(4_000)
  expect(ui.stateEl.textContent).toBe("baseline")
  expect(ui.logs.filter((line) => line === "recordPeak(77)")).toHaveLength(1)
})
