// smoke-emit-pkg copies this runner into the isolated consumer after installing the tarball.
import assert from "node:assert/strict"
import * as v6 from "xstate"
import { implementCheckoutFlow, implementTrafficLight, implementSession } from "@example/lights"
import * as v5 from "../legacy/runtime.mjs"
import { checkoutFlowMachine } from "../legacy/checkout-flow.machine.ts"
import { trafficLightMachine } from "../legacy/traffic-light.machine.ts"
import { sessionMachine } from "../legacy/session.machine.ts"

function trajectory(runtime, bind, steps) {
  const actions = []
  const clock = new runtime.SimulatedClock()
  const actor = runtime.createActor(
    bind((note) => {
      actions.push(note)
    }),
    { clock },
  )
  function capture() {
    const { value, context, status } = actor.getSnapshot()
    assert.notEqual(status, "error")
    return structuredClone({ value, context, status, actions: actions.splice(0) })
  }
  try {
    actor.start()
    const states = [capture()]
    for (const step of steps) {
      if (typeof step === "number") clock.increment(step)
      else actor.send(typeof step === "string" ? { type: step } : step)
      states.push(capture())
    }
    return states
  } finally {
    actor.stop()
  }
}

function compare(oldBinding, newBinding, steps) {
  const expected = trajectory(v5, oldBinding, steps)
  const actual = trajectory(v6, newBinding, steps)
  assert.deepEqual(actual, expected)
  return actual
}

const light = compare(
  (log) => trafficLightMachine.provide({ actions: { logTransition: (_, { note }) => log(note) } }),
  (logTransition) => implementTrafficLight({ actions: { logTransition } }),
  [3999, "EMERGENCY", "RESUME", 1, 3999, "NEXT", 2000],
)
assert.deepEqual(
  light.map((step) => step.value),
  ["red", "red", "flashing", "red", "red", "green", "yellow", "red"],
)

for (const steps of [
  ["PAY_OK", "SHIP_OK"],
  ["SHIP_OK", "PAY_OK"],
]) {
  const checkout = compare(
    () => checkoutFlowMachine,
    () => implementCheckoutFlow({}),
    steps,
  )
  assert.deepEqual(checkout.at(-1).value, { active: { payment: "paid", shipping: "shipped" } })
}

const allowed = (level, limit) => level >= limit
const session = compare(
  (log) =>
    sessionMachine.provide({
      actions: { trace: (_, { note }) => log(note) },
      guards: { allowed: (_, { level, limit }) => allowed(level, limit) },
    }),
  (trace) => implementSession({ actions: { trace }, guards: { allowed } }),
  [
    { type: "OPEN", level: 6 },
    "RESUME",
    { type: "OPEN", level: 7 },
    "MOVE",
    "PAUSE",
    "RESUME",
    9,
    "PAUSE",
    "RESUME",
    1, // First timer's deadline after reentry
    9,
  ],
)
assert.deepEqual(session[1].actions, ["exit ready", "exit lobby", "parent", "enter denied"])
assert.deepEqual(session[3].context, { label: "trial", limit: 7 })
assert.deepEqual(session[3].actions, [
  "exit ready",
  "exit lobby",
  "trial",
  "enter running",
  "enter left",
  "enter right",
])
assert.deepEqual(session[4].actions, [
  "exit right",
  "exit left",
  "left",
  "right",
  "moved left",
  "moved right",
])
assert.deepEqual(session[10].value, { running: { lanes: { left: "waiting", right: "waiting" } } })
assert.deepEqual(session[11].actions, ["exit left", "timeout", "moved left"])
console.log("v5 and v6 actor trajectories matched")
