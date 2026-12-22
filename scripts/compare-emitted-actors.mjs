// smoke-emit-pkg copies this runner into the isolated consumer after installing the tarball.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import * as v6 from "xstate"
import pkg from "xstate/package.json" with { type: "json" }
import * as emotionV5 from "../legacy/emotion-intake-engine.machine.ts"
import * as riskV5 from "../legacy/risk-order-flow.machine.ts"
import { orderFlowMachine } from "../legacy/order-flow.machine.ts"
import * as v5 from "../legacy/runtime.mjs"
import { checkoutFlowMachine } from "../legacy/checkout-flow.machine.ts"
import { trafficLightMachine } from "../legacy/traffic-light.machine.ts"
import { sessionMachine } from "../legacy/session.machine.ts"

const {
  implementCheckoutFlow,
  implementFogHarbor,
  rulesFogHarbor,
  implementTrafficLight,
  implementSession,
  implementOrderFlow,
  implementRiskOrderFlow,
  implementEmotionIntakeEngine,
  rulesEmotionIntakeEngine,
  rulesRiskOrderFlow,
  StimulusTone,
  RiskLevel,
} = await import(process.argv[2])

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

// FogHarbor uses v6-only nominal errors and assignments. Exercise both v6 entries.
const harbor = trajectory(v6, () => implementFogHarbor({}), [
  "INSPECT",
  "INSPECT",
  "BOATHOUSE",
  "INSPECT",
  "RADIO",
  { type: "TUNE", frequency: "1742" },
  "TOWER",
])
assert.deepEqual(
  harbor.map(({ context }) =>
    rulesFogHarbor.evalRule_progress({ context, event: { type: "INSPECT" } }),
  ),
  [0, 1, 1, 1, 2, 2, 3, 3],
)
assert.equal(harbor.at(-1).value, "Tower")

const light = compare(
  (log) => trafficLightMachine.provide({ actions: { logTransition: (_, { note }) => log(note) } }),
  (logTransition) => implementTrafficLight({ actions: { logTransition } }),
  [3999, "EMERGENCY", "RESUME", 1, 3999, "NEXT", 2000],
)
assert.deepEqual(
  light.map((step) => step.value),
  ["red", "red", "flashing", "red", "red", "green", "yellow", "red"],
)

// Even without host slots, generated context and transition handlers need an evaluator.
const checkoutJson = JSON.stringify(v6.machineToJSON(implementCheckoutFlow({})))
assert.ok(checkoutJson.includes('"@code"'))
writeFileSync("checkout.json", checkoutJson)
const cli = fileURLToPath(new URL(pkg.bin.xstate, import.meta.resolve("xstate/package.json")))
const validation = spawnSync(process.execPath, [cli, "validate", "checkout.json"], {
  encoding: "utf8",
  timeout: 10000,
})
assert.ifError(validation.error)
assert.equal(validation.status, 1, validation.stderr || validation.stdout)
assert.partialDeepStrictEqual(JSON.parse(validation.stdout), {
  command: "validate",
  xstateVersion: pkg.version,
  ok: false,
  error: {
    code: "EVALUATOR_REQUIRED",
    details: {
      paths: [
        "/context",
        "/states/active/states/payment/states/unpaid/on/PAY_OK",
        "/states/active/states/shipping/states/preparing/on/SHIP_OK",
      ],
    },
  },
})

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

const stimuli = [
  { type: "STIMULUS", kind: "praise", intensity: 10 },
  { type: "STIMULUS", kind: "praise", intensity: 70 },
  { type: "STIMULUS", kind: "insult", intensity: 90 },
  { type: "STIMULUS", kind: "other", intensity: 0 },
]
const emotion = compare(
  (log) =>
    emotionV5.emotionIntakeEngineMachine.provide({
      actions: {
        recordTrigger: (_, { reason }) => log(reason),
        recordPeak: (_, { level }) => log(level),
      },
    }),
  (log) => implementEmotionIntakeEngine({ actions: { recordTrigger: log, recordPeak: log } }),
  stimuli,
)
assert.deepEqual(
  emotion.slice(1).map(({ value, actions }) => [value, actions]),
  [
    ["warm", ["positive_stimulus"]],
    ["tense", [70]],
    ["defensive", ["intense_hostility"]],
    ["calm", []],
  ],
)
for (const event of stimuli) {
  for (const tone of [StimulusTone.Neutral, StimulusTone.Harsh(85)]) {
    const input = { context: { ...emotion[0].context, tone }, event }
    for (const rule of ["arousalDelta", "peakIntensity", "tags", "evaluateTrigger"]) {
      const fn = "evalRule_" + rule + "WithTrace"
      assert.deepEqual(rulesEmotionIntakeEngine[fn](input), emotionV5[fn](input))
    }
  }
}

const submit = { type: "SUBMIT", money: { amount: 10000, currency: "CNY" } }
const risk = trajectory(
  v5,
  (log) =>
    riskV5.riskOrderFlowMachine.provide({
      actions: { notifyReviewer: (_, { reason }) => log(reason) },
    }),
  [submit],
)
// Instrument only the v6 actor. The legacy emitter may recompute the decision.
let reads = 0
const measured = trajectory(
  v6,
  (notifyReviewer) =>
    implementRiskOrderFlow({
      actions: {
        notifyReviewer,
        recordReject() {
          assert.fail("unexpected rejection")
        },
      },
    }),
  [
    {
      type: "SUBMIT",
      money: {
        get amount() {
          reads++
          return 10000
        },
        currency: "CNY",
      },
    },
  ],
)
assert.equal(reads, 1)
assert.deepEqual(measured, risk)
assert.equal(measured[1].value, "awaitingApproval")
assert.deepEqual(measured[1].actions, ["high_amount"])
for (const level of [
  RiskLevel.Low,
  RiskLevel.Medium("review"),
  RiskLevel.High(81),
  { manualFlag: true },
  "bypass",
]) {
  const input = { context: { ...risk[0].context, risk: level }, event: submit }
  assert.deepEqual(
    rulesRiskOrderFlow.evalRule_evaluateOrderWithTrace(input),
    riskV5.evalRule_evaluateOrderWithTrace(input),
  )
}

const bindOrder = (notifyUser, chargeCard) =>
  implementOrderFlow({
    actions: { logStart() {}, incRetry() {}, recordError: assert.fail, notifyUser },
    guards: { canRetry: () => false, isHighValue: (amount) => amount >= 10000 },
    actors: { chargeCard },
  })
const approval = compare(
  (log) =>
    orderFlowMachine.provide({
      actions: { notifyUser: (_, { msg }) => log(msg) },
      guards: { isHighValue: (_, { amount }) => amount >= 10000 },
    }),
  (log) => bindOrder(log, assert.fail),
  [{ type: "SUBMIT", amount: 10000 }, 14999, 1],
)
assert.deepEqual(
  approval.map((step) => step.value),
  ["idle", "awaitingApproval", "awaitingApproval", "cancelled"],
)

const charges = []
const order = v6.createActor(
  bindOrder(assert.fail, async (id, signal) => {
    charges.push([id, signal.aborted])
    return "paid"
  }),
)
try {
  order.start()
  order.send({ type: "SUBMIT", amount: 10 })
  assert.equal(order.getSnapshot().value, "charging")
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(charges, [["ord_001", false]])
  assert.equal(order.getSnapshot().value, "paid")
  assert.equal(order.getSnapshot().status, "done")
} finally {
  order.stop()
}
console.log(process.argv[2], "v5 and v6 actor trajectories and rule traces matched")
