import { createActor } from "xstate"
import { implementFogHarbor, rulesFogHarbor as rules } from "../generated/fog-harbor.machine.js"
import { highlightState, renderMermaid } from "../mermaid-view"
import source from "../../../../examples/models/fog-harbor/fog-harbor.sc?raw"
import diagram from "../generated/fog-harbor.mmd?raw"
import scene from "./scene.html?raw"
import "./style.css"

type Input = Required<Parameters<typeof rules.evaluateAll>[0]>
type HarborEvent = Input["event"]
const clues = ["dockClue", "boatClue", "message", "chart", "distress"] as const
const places = [
  ["Dock", "DOCK", "调查码头"],
  ["Radio", "RADIO", "查看说明"],
  ["Boathouse", "BOATHOUSE", "调查船坞"],
  ["Tower", "TOWER", "查阅海图"],
] as const

export function mountHarbor(host: HTMLElement) {
  host.innerHTML = scene
  const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
    host.querySelector<T>(selector)!
  const button = (id: string) => el<HTMLButtonElement>(`#${id}`)
  const text = (selector: string, value: string) => {
    el(selector).textContent = value
  }
  const frequency = el<HTMLInputElement>("#frequency")
  const inspector = el<HTMLDialogElement>("#inspector")
  const steps = el("#transitions")
  const machine = implementFogHarbor({})
  let actor = createActor(machine)
  let last: Input | undefined

  function render() {
    const { context, value, status, output } = actor.getSnapshot()
    // These projections only read context. No event is sent while rendering.
    const input = { context }
    const progress = rules.evalRule_progressWithTrace(input)
    const objective = rules.evalRule_objectiveWithTrace(input)
    const open = rules.evalRule_towerOpen(input)
    const done = status === "done"

    for (const [name, , action] of places) {
      const marker = button(`to-${name}`)
      marker.disabled = done
      if (value === name) {
        marker.setAttribute("aria-current", "location")
        text("#place", marker.textContent.trim())
        text("#inspect span", action)
      } else {
        marker.removeAttribute("aria-current")
      }
    }
    el("#tower-lock").toggleAttribute("hidden", open)
    el("#tower-light").toggleAttribute("hidden", !open)
    button("to-Tower").setAttribute("aria-label", open ? "灯塔" : "灯塔，塔门上锁")
    host.dataset.state = value
    if (output) text("#place", `结局 · ${output.title}`)
    el("#objective").hidden = done
    text("#objective", `目标 · ${objective.value.title}`)
    text("#feedback", output?.text ?? context.feedback)
    button("inspect").hidden = done
    button("replay").hidden = !done
    el("#tune").hidden = value !== "Radio"
    el("#signal").hidden = value !== "Tower" || !rules.evalRule_canSignal(input)

    text("#progress", String(progress.value))
    host.querySelectorAll(".harbor-meter i").forEach((part, index) => {
      part.classList.toggle("lit", index < progress.value)
    })
    for (const key of clues) {
      const note = context[key]
      el(`#${key}`).classList.toggle("found", note._tag === "Some")
      text(`#${key} p`, note._tag === "Some" ? note.value : "待发现")
    }
    el("#hint").hidden = done
    text("#hint p", objective.value.text)

    highlightState(el("#game-diagram"), value)
    text("#machine-state", value)
    text("#last-event", last?.event.type ?? "—")
    text("#snapshot", JSON.stringify({ value, status, context, output }, null, 2))
    text("#progress-trace", JSON.stringify(done ? { progress } : { progress, objective }, null, 2))
    el("#decode-trace").hidden = last?.event.type !== "TUNE"
    if (last?.event.type === "TUNE") {
      text(
        "#decode-trace pre",
        JSON.stringify(
          rules.evalRule_decodeWithTrace({ context: last.context, event: last.event }),
          null,
          2,
        ),
      )
    }
  }

  function send(event: HarborEvent) {
    const before = actor.getSnapshot()
    if (!before.can(event)) return
    last = { context: before.context, event }
    actor.send(event)
    const next = actor.getSnapshot()
    const entry = document.createElement("li")
    const label = event.type === "TUNE" ? `TUNE(${event.frequency})` : event.type
    entry.textContent = `${before.value}  →  ${label}  →  ${next.value}`
    steps.prepend(entry)
    if (steps.childElementCount > 30) steps.lastElementChild?.remove()
    render()
    if (next.status === "done") button("replay").focus()
  }

  function start() {
    last = undefined
    const initial = document.createElement("li")
    actor.start()
    initial.textContent = `启动  →  ${actor.getSnapshot().value}`
    steps.replaceChildren(initial)
    frequency.value = ""
    el<HTMLDetailsElement>("#hint").open = false
    render()
  }

  function restart() {
    actor.stop()
    actor = createActor(machine)
    start()
    button("inspect").focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }

  function pane(selected: "source" | "trace" | "diagram") {
    for (const key of ["source", "trace", "diagram"]) {
      el(`#${key}-pane`).hidden = selected !== key
      button(`${key}-tab`).setAttribute("aria-pressed", String(selected === key))
    }
    if (!inspector.open) inspector.showModal()
    button(`${selected}-tab`).focus()
    if (selected === "diagram" && !host.querySelector("#game-diagram svg")) {
      void renderMermaid(el("#game-diagram"), el("#diagram-pane pre"), diagram)
    }
  }

  text("#source-pane pre", source)
  for (const key of ["source", "trace", "diagram"] as const) {
    button(`${key}-tab`).onclick = () => pane(key)
  }
  button("open-source").onclick = () => pane("source")
  button("open-trace").onclick = () => pane("trace")
  button("close-inspector").onclick = () => inspector.close()
  for (const [name, type] of places) button(`to-${name}`).onclick = () => send({ type })
  button("inspect").onclick = () => send({ type: "INSPECT" })
  button("west").onclick = () => send({ type: "WEST" })
  button("east").onclick = () => send({ type: "EAST" })
  button("restart").onclick = button("replay").onclick = restart
  el<HTMLFormElement>("#tune").onsubmit = (event) => {
    event.preventDefault()
    send({ type: "TUNE", frequency: frequency.value })
    frequency.select()
  }
  start()
}
