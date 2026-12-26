// smoke-emit-pkg copies this runner into the isolated consumer after installing the tarball.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createActor, machineToJSON, SimulatedClock } from "xstate"
import pkg from "xstate/package.json" with { type: "json" }

function trajectory(bind, steps, input) {
  const actions = []
  const clock = new SimulatedClock()
  const actor = createActor(
    bind((note) => {
      actions.push(note)
    }),
    { clock, input },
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

function checkHarbor({ implementFogHarbor, rulesFogHarbor }) {
  const harbor = trajectory(
    () => implementFogHarbor({}),
    [
      "INSPECT",
      "INSPECT",
      "BOATHOUSE",
      "INSPECT",
      "RADIO",
      { type: "TUNE", frequency: "1742" },
      "TOWER",
    ],
  )
  assert.deepEqual(
    harbor.map(({ context }) =>
      rulesFogHarbor.evalRule_progress({ context, event: { type: "INSPECT" } }),
    ),
    [0, 1, 1, 1, 2, 2, 3, 3],
  )
  assert.equal(harbor.at(-1).value, "Tower")
  return harbor
}

function checkTrafficLight({ implementTrafficLight }) {
  const light = trajectory(
    (logTransition) => implementTrafficLight({ actions: { logTransition } }),
    [3999, "EMERGENCY", "RESUME", 1, 3999, "NEXT", 2000],
  )
  assert.deepEqual(
    light.map(({ value, actions }) => [value, actions]),
    [
      ["red", []],
      ["red", []],
      ["flashing", []],
      ["red", ["resumed from emergency"]],
      ["red", []],
      ["green", ["auto: red -> green"]],
      ["yellow", ["green -> yellow"]],
      ["red", ["auto: yellow -> red"]],
    ],
  )
  return light
}

function checkCheckout({ implementCheckoutFlow }) {
  // Even without host slots, generated context and transition handlers need an evaluator.
  const checkoutJson = JSON.stringify(machineToJSON(implementCheckoutFlow({})))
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

  return [
    ["PAY_OK", "SHIP_OK"],
    ["SHIP_OK", "PAY_OK"],
  ].map((steps) => {
    const checkout = trajectory(() => implementCheckoutFlow({}), steps)
    assert.deepEqual(
      checkout[1].value.active,
      steps[0] === "PAY_OK"
        ? { payment: "paid", shipping: "preparing" }
        : { payment: "unpaid", shipping: "shipped" },
    )
    assert.deepEqual(checkout.at(-1).value, { active: { payment: "paid", shipping: "shipped" } })
    return checkout
  })
}

function checkSession({ implementSession }) {
  const allowed = (level, limit) => level >= limit
  const session = trajectory(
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
  assert.equal(session[1].value, "denied")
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
  assert.deepEqual(session[11].actions, [
    "exit left",
    "xstate.after.10.Session.running.lanes.left.waiting",
    "moved left",
  ])
  return session
}

function checkEmotion({
  implementEmotionIntakeEngine,
  rulesEmotionIntakeEngine: rules,
  StimulusTone,
  EmotionTrigger,
}) {
  const stimuli = [
    { type: "STIMULUS", kind: "praise", intensity: 10 },
    { type: "STIMULUS", kind: "praise", intensity: 70 },
    { type: "STIMULUS", kind: "insult", intensity: 90 },
    { type: "STIMULUS", kind: "other", intensity: 0 },
  ]
  const emotion = trajectory(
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
  const traces = []
  for (const [tone, harsh] of [
    [StimulusTone.Neutral, false],
    [StimulusTone.Harsh(85), true],
  ]) {
    const context = { ...emotion[0].context, tone }
    const results = stimuli.map((event) => {
      const input = { context, event }
      return {
        delta: rules.evalRule_arousalDeltaWithTrace(input),
        peak: rules.evalRule_peakIntensityWithTrace(input),
        tags: rules.evalRule_tagsWithTrace(input),
        trigger: rules.evalRule_evaluateTriggerWithTrace(input),
      }
    })
    assert.deepEqual(
      results.map(({ delta }) => delta.value),
      harsh ? [-6, 9, 52, 12] : [-18, -3, 40, 0],
    )
    assert.deepEqual(
      results.map(({ peak }) => peak.value),
      [20, 70, 90, 10],
    )
    assert.deepEqual(
      results.map(({ tags }) => tags.value),
      [["soothing"], ["intense", "soothing"], ["hostile", "intense", "escalated"], ["neutral"]],
    )
    assert.deepEqual(
      results.map(({ trigger }) => trigger.value),
      harsh
        ? Array(4).fill(EmotionTrigger.Hostility("harsh_tone_override"))
        : [
            EmotionTrigger.Warmth("positive_stimulus"),
            EmotionTrigger.Frustration("high_intensity", 70),
            EmotionTrigger.Hostility("intense_hostility"),
            EmotionTrigger.Calm,
          ],
    )
    assert.equal(results[2].trigger.facts.escalated, true)
    assert.equal(results[3].tags.matchedArms[0].wildcard, true)
    if (harsh) assert.deepEqual(results[2].trigger.matchedArms[0].bindings, { sev: 85 })
    traces.push(results)
  }
  return { emotion, traces }
}

function checkRisk({ implementRiskOrderFlow, rulesRiskOrderFlow, RiskLevel, Decision }) {
  // Matching and dispatching actions must share one decision.
  let reads = 0
  const risk = trajectory(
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
      "APPROVE",
      "PAID",
    ],
    { risk: RiskLevel.Low },
  )
  assert.equal(reads, 1)
  assert.deepEqual(
    risk.map((s) => s.value),
    ["idle", "awaitingApproval", "charging", "paid"],
  )
  assert.equal(risk.at(-1).status, "done")
  assert.deepEqual(risk[1].actions, ["high_amount"])
  const submit = { type: "SUBMIT", money: { amount: 10000, currency: "CNY" } }
  const traces = []
  for (const [level, expected, ruleId, bindings = {}] of [
    [RiskLevel.Low, Decision.Review("high_amount"), "evaluateOrder#5"],
    [
      RiskLevel.Medium("review"),
      Decision.Review("review"),
      "evaluateOrder#4",
      { reason: "review" },
    ],
    [RiskLevel.High(81), Decision.Reject("high_risk"), "evaluateOrder#3", { score: 81 }],
    [{ manualFlag: true }, Decision.Review("manual_flag"), "evaluateOrder#2"],
    ["bypass", Decision.Approve, "evaluateOrder#1"],
  ]) {
    const input = { context: { ...risk[0].context, risk: level }, event: submit }
    const trace = rulesRiskOrderFlow.evalRule_evaluateOrderWithTrace(input)
    assert.deepEqual(trace.value, expected)
    assert.deepEqual(
      trace.matchedArms.map((arm) => [arm.ruleId, arm.bindings]),
      [[ruleId, bindings]],
    )
    traces.push(trace)
  }
  return { risk, traces }
}

async function checkOrder({ implementOrderFlow, rulesOrderFlow }) {
  const bindOrder = (notifyUser, chargeCard) =>
    implementOrderFlow({
      actions: { logStart() {}, recordError: assert.fail, notifyUser },
      guards: { isHighValue: (amount) => amount >= 1000 },
      actors: { chargeCard },
    })
  const approval = trajectory(
    (log) => bindOrder(log, assert.fail),
    [{ type: "SUBMIT", amount: 1000 }, 14999, 1],
  )
  assert.deepEqual(
    approval.map((step) => step.value),
    ["idle", "awaitingApproval", "awaitingApproval", "cancelled"],
  )

  assert.deepEqual(approval.at(-1).actions, ["审批超时 (15s)"])
  assert.equal(approval.at(-1).status, "done")

  const charges = []
  const order = createActor(
    bindOrder(assert.fail, async (id, retryCount, signal) => {
      charges.push([id, retryCount, signal.aborted])
      return "paid"
    }),
  )
  try {
    order.start()
    order.send({ type: "SUBMIT", amount: 10 })
    assert.equal(order.getSnapshot().value, "charging")
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(charges, [["ord_001", 0, false]])
    assert.equal(order.getSnapshot().value, "paid")
    assert.equal(order.getSnapshot().status, "done")
  } finally {
    order.stop()
  }
  const retries = [1, 2].map((retryCount) =>
    rulesOrderFlow.evalRule_mayRetryWithTrace({
      context: { ...approval[0].context, retryCount },
      event: { type: "SUBMIT", amount: 10 },
    }),
  )
  assert.deepEqual(
    retries.map((trace) => [trace.value, trace.matchedArms[0].ruleId]),
    [
      [true, "mayRetry#0"],
      [false, "mayRetry#1"],
    ],
  )
  return { approval, retries }
}

// Check fixture expectations independently, then compare every snapshot and full rule trace.
async function exercise(entry) {
  const api = await import(entry)
  return {
    harbor: checkHarbor(api),
    light: checkTrafficLight(api),
    checkout: checkCheckout(api),
    session: checkSession(api),
    emotion: checkEmotion(api),
    risk: checkRisk(api),
    order: await checkOrder(api),
  }
}

const packed = await exercise(process.argv[2])
const standalone = await exercise(process.argv[3])
assert.deepEqual(standalone, packed)
console.log("Standalone and packed actor trajectories and rule traces matched")
