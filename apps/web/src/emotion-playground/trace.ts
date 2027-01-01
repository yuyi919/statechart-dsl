import { toReasonerFacts, type LiveRuleEvaluation } from "@stateclause/compiler/browser"
import type { Evaluation } from "./stimulus.js"

export const displayValue = (value: unknown) =>
  typeof value === "string" ? value : value == null ? "-" : JSON.stringify(value)

export function renderTrace(
  traceBox: HTMLElement,
  ctxEl: HTMLElement,
  { report, input, tone, state, context }: Extract<Evaluation, { kind: "sent" }>,
) {
  const all = report.results
  const arousal = all.arousalDelta
  const peak = all.peakIntensity
  const tags = all.tags
  const trigger = all.evaluateTrigger

  const triggerVal = trigger?.value as Record<string, unknown> | undefined
  const triggerLabel =
    triggerVal && typeof triggerVal === "object" && "_tag" in triggerVal
      ? `${displayValue(triggerVal._tag)}${triggerVal.reason ? `(${displayValue(triggerVal.reason)})` : ""}`
      : displayValue(trigger?.value)

  ctxEl.textContent = JSON.stringify(
    {
      state,
      context,
      input: {
        kind: input.event.kind,
        intensity: input.event.intensity,
        trust: input.context.trust,
        fatigue: input.context.fatigue,
        tone,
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
  const traceDetails = document.createElement("details")
  const traceSummary = document.createElement("summary")
  traceSummary.textContent = "查看规则命中详情"
  traceDetails.append(traceSummary, traceList)
  traceBox.append(traceDetails)

  if (trigger) {
    const details = document.createElement("details")
    details.className = "mermaid-source"
    const summary = document.createElement("summary")
    summary.textContent = "查看 Reasoner 事实"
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
