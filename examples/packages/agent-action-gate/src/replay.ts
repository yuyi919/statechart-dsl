import { createActor, SimulatedClock, type SendableEventFromLogic } from "xstate"
import { implementAgentActionGate } from "../dist/model/agent-action-gate.machine.js"

type Event = SendableEventFromLogic<ReturnType<typeof implementAgentActionGate>>
type Action = keyof Parameters<typeof implementAgentActionGate>[0]["actions"]

// Only the tool name comes from the proposal. IDs, decisions and results belong to the host.
function request(id: string, tool: string): Event {
  return { type: "REQUEST", id, tool }
}

function step(input: Event | number, state: string, failures: number, ...calls: Action[]) {
  const command = typeof input === "number" ? { advanceMs: input } : { event: input }
  return { command, expected: { state, calls }, failures }
}

// Business expectations are independent of both the interpreter and the generated actor.
export const initial = { state: "Ready", calls: [] }
export const steps = [
  step(request("a", "apply"), "Pending", 0, "seekApproval"),
  step({ type: "APPROVE", id: "other" }, "Pending", 0, "block"),
  step(request("b", "preview"), "Pending", 0, "block"),
  step({ type: "APPROVE", id: "a" }, "Running", 0, "applyChange"),
  step({ type: "APPROVE", id: "a" }, "Running", 0, "block"),
  step({ type: "FAILED", id: "a" }, "Ready", 1, "recordFailure"),

  // A denial or timeout must not erase the previous execution failure.
  step(request("c", "apply"), "Pending", 1, "seekApproval"),
  step({ type: "DENY", id: "c" }, "Ready", 1, "block"),
  step(request("d", "apply"), "Pending", 1, "seekApproval"),
  step(30_000, "Ready", 1, "block"),
  step({ type: "APPROVE", id: "d" }, "Ready", 1, "block"),
  step(request("e", "erase"), "Ready", 1, "block"),
  step(request("f", "preview"), "Running", 1, "preview"),
  step({ type: "SUCCEEDED", id: "a" }, "Running", 1, "block"),
  step({ type: "FAILED", id: "f" }, "Cooling", 2, "recordFailure", "trip"),

  step(4_999, "Cooling", 2),
  step(request("g", "preview"), "Cooling", 2, "block"),
  step({ type: "APPROVE", id: "d" }, "Cooling", 2, "block"),
  step(1, "Ready", 0, "reset"),
  step(request("h", "preview"), "Running", 0, "preview"),
  step({ type: "FAILED", id: "h" }, "Ready", 1, "recordFailure"),
  step(request("i", "preview"), "Running", 1, "preview"),
  step({ type: "SUCCEEDED", id: "i" }, "Ready", 0),
]

// No tool I/O. Record the ID actually handed to each mock, independently of the input log.
export function replay() {
  const clock = new SimulatedClock()
  const calls: Action[] = []
  const ids: string[] = []
  function record(name: Action, id?: string) {
    calls.push(name)
    if (id !== undefined) ids.push(id)
  }
  const machine = implementAgentActionGate({
    actions: {
      preview: (id) => record("preview", id),
      seekApproval: (id) => record("seekApproval", id),
      applyChange: (id) => record("applyChange", id),
      block: () => record("block"),
      recordFailure: () => record("recordFailure"),
      trip: () => record("trip"),
      reset: () => record("reset"),
    },
  })
  const actor = createActor(machine, { clock })
  const snapshot = () => {
    const { value: state, context, status, error } = actor.getSnapshot()
    if (status === "error") throw error
    return { state, calls: calls.splice(0), failures: context.failures, ids: ids.splice(0) }
  }
  try {
    actor.start()
    const trace = [snapshot()]
    for (const { command } of steps) {
      if ("event" in command) actor.send(command.event)
      else clock.increment(command.advanceMs)
      trace.push(snapshot())
    }
    return trace
  } finally {
    actor.stop()
  }
}
