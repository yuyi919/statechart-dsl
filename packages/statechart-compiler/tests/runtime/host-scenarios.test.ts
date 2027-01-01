import { assert, expect, test } from "vite-plus/test"
import { createActor } from "xstate"
import * as browser from "../../src/browser.js"
import * as node from "../../src/index.js"
import type { HostContract, HostScenario } from "../../src/browser.js"

const policy = `machine Decision {
  input { limit: number }
  context { limit: number = input.limit }
  events { CHECK(amount: number) RESET }
  actions { write }
  guards { online }
  ruleset small(event: CHECK) -> boolean {
    event.amount <= ctx.limit => true
    _ => false
  }
  initial Ready
  state Ready {
    on CHECK [guard online and ruleset small(event)] -> Accepted / write
    on CHECK -> Manual
  }
  state Accepted { on RESET -> Ready }
  state Manual { on RESET -> Ready }
}`

const startup = { allowedTargets: ["Ready"], allowedEffects: [] }
const check = { event: { type: "CHECK", amount: 5 }, allowedTargets: ["Accepted", "Manual"] }
const reset = { event: { type: "RESET" }, ...startup }
const sample = {
  input: { limit: 5 },
  guards: { online: true },
  initial: startup,
  steps: [check, reset],
} satisfies HostScenario
const contract = {
  initial: "Ready",
  actions: { write: {} },
  exact: true,
  scenarios: [sample],
} satisfies HostContract
const startupWrite = policy.replace("state Ready {", "state Ready { entry write")
const resetWrite = policy.replace("on RESET -> Ready", "on RESET -> Ready / write")
const terminated = policy.replace("state Accepted { on RESET -> Ready }", "final Accepted")

function validate(source: string, scenarios: readonly HostScenario[] = [sample]) {
  return browser.validateStatechartSource(source, { contract: { scenarios } })
}

test("the static contract and matching state names alone admit a side effect", async () => {
  for (const source of [startupWrite, resetWrite]) {
    const report = await browser.validateStatechartSource(source, {
      contract: { initial: "Ready", actions: { write: {} }, exact: true },
    })
    assert(report.ok, JSON.stringify(report.diagnostics))
    const replay = await browser.simulateStatechartSource(source, {
      input: sample.input,
      guards: sample.guards,
      steps: sample.steps.map(({ event }) => ({ event })),
    })
    assert(replay.ok, JSON.stringify(replay.error))
    expect(replay.trace.map(({ state }) => state)).toEqual(["Ready", "Accepted", "Ready"])
    expect(replay.trace.map(({ calls }) => calls)).toEqual([
      source === startupWrite ? ["write"] : [],
      ["online:true", "write"],
      ["write"], // a fresh Ready entry also runs on reset
    ])
  }
})

test("startup and reset violations point at the executed call, not another use or declaration", async () => {
  for (const [source, step, path, token] of [
    [startupWrite, 0, "initial", "entry write"],
    [resetWrite, 2, "steps[1]", "on RESET -> Ready / write"],
    [
      policy.replace("state Accepted {", "state Accepted { exit write"),
      2,
      "steps[1]",
      "exit write",
    ],
  ] as const) {
    const result = await validate(source)
    expect(result.ok).toBe(false)
    const lines = source.slice(0, source.indexOf(token) + token.indexOf("write")).split("\n")
    const line = lines.length
    const column = lines.at(-1)!.length + 1
    const errors = result.diagnostics.filter((d) => d.severity === "error")
    expect(errors).toMatchObject([
      {
        code: "host-protocol-effect",
        line,
        column,
        endLine: line,
        endColumn: column + 5,
      },
    ])
    expect(errors[0]?.message).toContain(`scenarios[0].${path}`)
    expect(errors[0]?.message).toContain(`step ${step}`)
    expect(errors[0]?.message).toContain("write")
    if (step) expect(errors[0]?.message).toContain("RESET")
  }
})

test("only sampled paths count, including guard fallbacks, the payload and startup input", async () => {
  const online = {
    ...sample,
    steps: [{ ...check, allowedTargets: ["Accepted"], allowedEffects: ["write"] }, reset],
  }
  const offline = { ...online, guards: { online: false } }
  const large = { ...online, input: { limit: 4 } }
  const changed = {
    ...sample,
    steps: [{ ...check, event: { type: "CHECK", amount: 6 }, allowedTargets: ["Accepted"] }],
  }
  expect((await validate(policy, [online])).ok).toBe(true)
  const result = await validate(policy, [online, offline, large, changed])
  expect(result.errorCount).toBe(3)
  for (const i of [1, 2, 3]) {
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "host-protocol-target",
        message: expect.stringContaining(`scenarios[${i}].steps[0]`),
        line: 17,
      }),
    )
  }
  for (const d of result.diagnostics.filter((d) => d.severity === "error")) {
    expect(d.message).toContain("CHECK")
    expect(d.message).toContain("Accepted")
    expect(d.message).toContain("Manual")
  }
  const noWrite = { ...check, allowedTargets: ["Manual"], allowedEffects: [] }
  expect((await validate(policy, [{ ...offline, steps: [noWrite, reset] }])).ok).toBe(true)
})

test("done must be explicit and last, even when the terminal state has the expected name", async () => {
  const result = await validate(terminated)
  expect(result.diagnostics.filter((d) => d.severity === "error")).toMatchObject([
    {
      code: "host-protocol-status",
      message: expect.stringContaining("done"),
      line: 16,
    },
  ])
  const finish = { ...check, status: "done" } as const
  expect((await validate(terminated, [{ ...sample, steps: [finish] }])).ok).toBe(true)
  expect((await validate(terminated, [{ ...sample, steps: [finish, reset] }])).ok).toBe(false)
  expect((await validate(policy, [{ ...sample, steps: [finish] }])).ok).toBe(false)
  const alreadyDone = "machine Gate { initial Ready final Ready }"
  const report = await validate(alreadyDone, [{ initial: startup, steps: [] }])
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "host-protocol-status",
      message: expect.stringContaining("step 0"),
    }),
  )
})

test("all public entries reject before touching real bindings and preserve the last good version", async () => {
  for (const api of [browser, node]) {
    let reads = 0
    let writes = 0
    let checks = 0
    const options = {
      contract: JSON.parse(JSON.stringify(contract)) as node.HostContract,
      input: sample.input,
      get actions() {
        reads++
        return {
          write() {
            writes++
          },
        }
      },
      get guards() {
        reads++
        return {
          online() {
            checks++
            return true
          },
        }
      },
    }
    const store = api.createLiveMachineStore(options)
    const first = await store.apply(policy)
    const second = await store.apply(policy)
    assert(first.ok && second.ok)
    const actor = createActor(second.machine).start()
    reads = 0
    try {
      for (const source of [startupWrite, resetWrite, terminated]) {
        const report = await api.validateStatechartSource(source, options)
        const outline = await api.outlineStatechartSource(source, options)
        const live = await api.loadLiveMachine(source, options)
        const update = await store.apply(source)
        expect({ reads, writes, checks }).toEqual({ reads: 0, writes: 0, checks: 0 })
        assert(!report.ok && !outline.ok && !live.ok && !update.ok)
        expect(outline.machines[0]?.contracts).toBeUndefined()
        for (const result of [outline, live, update])
          expect(result.diagnostics).toEqual(report.diagnostics)
        expect(store.snapshot()).toMatchObject({
          version: 2,
          historyDepth: 1,
          lastDiagnostics: report.diagnostics,
        })
        expect(store.getCurrent()).toBe(second.bundle)
      }
      actor.send(check.event)
      expect(actor.getSnapshot().value).toBe("Accepted")
      actor.send(reset.event)
      expect(actor.getSnapshot().value).toBe("Ready")
      expect({ writes, checks }).toEqual({ writes: 1, checks: 1 })
      expect(store.rollback()).toBe(first.bundle)
    } finally {
      actor.stop()
    }
  }
})

test("checking all constraints at a divergent step preserves independent diagnostics", async () => {
  const result = await validate(terminated, [
    {
      ...sample,
      steps: [{ ...check, allowedEffects: [], allowedTargets: ["Manual"] }, reset],
    },
  ])
  expect(
    result.diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => d.code)
      .sort((a, b) => String(a).localeCompare(String(b))),
  ).toEqual(["host-protocol-effect", "host-protocol-status", "host-protocol-target"])
  expect(
    result.diagnostics.every((d) => d.severity !== "error" || d.message.includes("step 1")),
  ).toBe(true)
})

test("signals and actions in the same macrostep count even after a raised event changes state", async () => {
  const source = `machine Routed {
    events { ASK RESTORE }
    internalEvents { NEXT }
    emitted { Saved }
    actions { write }
    initial Ready
    state Ready { on ASK -> Waiting }
    state Waiting { on RESTORE -> Routing / raise NEXT }
    state Routing { on NEXT -> Ready / write, emit Saved }
  }`
  const ask = { event: { type: "ASK" }, allowedTargets: ["Waiting"] }
  const restore = { event: { type: "RESTORE" }, ...startup }
  const result = await validate(source, [{ initial: startup, steps: [ask, restore] }])
  const mistakes = result.diagnostics.filter((d) => d.severity === "error")
  expect(mistakes.map((d) => d.code)).toEqual(Array(3).fill("host-protocol-effect"))
  const allowedEffects = ["raise:NEXT", "write", "emit:Saved"]
  for (const effect of allowedEffects)
    expect(mistakes).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining(effect) }),
    )
  const fixed = await validate(source, [{ steps: [ask, { ...restore, allowedEffects }] }])
  assert(fixed.ok, JSON.stringify(fixed.diagnostics))
})

test("pending calls, virtual timers and delayed writes cannot escape an explicit empty effect list", async () => {
  const source = `machine Wait {
    events { CANCEL }
    actions { write }
    actors { read: number }
    delays { pause }
    initial Busy
    state Busy {
      invoke read {}
      after pause -> Ready / write
      on CANCEL -> Ready
    }
    state Ready {}
  }`
  const scenario = {
    actors: { read: "pending" },
    delays: { pause: 10 },
    initial: { allowedTargets: ["Busy"], allowedEffects: [] },
    steps: [{ event: { type: "CANCEL" }, ...startup }],
  } satisfies HostScenario
  const started = ["start:read", "delay:pause", "timer:schedule"]
  const stopped = ["stop:read", "timer:cancel"]
  const admitted = { ...scenario, initial: { ...scenario.initial, allowedEffects: started } }
  const timed = { ...admitted, steps: [{ advanceMs: 10, ...startup }] }
  const report = await validate(source, [scenario, admitted, timed])
  const errors = report.diagnostics.filter((d) => d.severity === "error")
  for (const [index, effects] of [started, stopped, ["stop:read", "write"]].entries()) {
    const items = errors.filter((d) => d.message.includes(`scenarios[${index}]`))
    expect(items, JSON.stringify(errors)).toHaveLength(effects.length)
    for (const effect of effects)
      expect(items).toContainEqual(
        expect.objectContaining({
          code: "host-protocol-effect",
          message: expect.stringContaining(effect),
        }),
      )
  }
  const good = {
    ...admitted,
    steps: [{ event: { type: "CANCEL" }, ...startup, allowedEffects: stopped }],
  }
  assert((await validate(source, [good])).ok)
  const proof = await browser.simulateStatechartSource(source, {
    actors: scenario.actors,
    delays: scenario.delays,
    steps: [{ event: { type: "CANCEL" } }],
  })
  expect(proof.trace).toEqual([
    { state: "Busy", calls: ["start:read"] },
    { state: "Ready", calls: ["stop:read"] },
  ])
})

test("full state trees are matched structurally, with no accidental root or partial match", async () => {
  const source = `machine Tree {
    initial Both
    parallel Both {
      region Left { initial A state A {} }
      region Right { initial B state B {} }
    }
  }`
  const tree = { Both: { Right: "B", Left: "A" } }
  expect((await validate(source, [{ initial: { allowedTargets: [tree] }, steps: [] }])).ok).toBe(
    true,
  )
  for (const partial of ["Both", { Both: { Left: "A" } }])
    expect(
      (await validate(source, [{ initial: { allowedTargets: [partial] }, steps: [] }])).diagnostics,
    ).toContainEqual(expect.objectContaining({ code: "host-protocol-target" }))
})

test("bad scenario data, missing doubles or unsupported execution never imply success", async () => {
  let calls = 0
  for (const [scenarios, cause] of [
    [[], "non-empty"],
    [[null], "steps"],
    [[{ ...sample, guards: {} }], "missing-binding"],
    [
      [
        {
          ...sample,
          guards: {
            online: () => {
              calls++
              return true
            },
          },
        },
      ],
      "invalid-arguments",
    ],
    [[{ ...sample, guards: { online: true, other: true } }], "invalid-arguments"],
    [[{ ...sample, input: { limit: "5" } }], "invalid-input"],
    [[{ ...sample, initial: { allowedTargets: [] } }], "allowedTargets"],
    [[{ ...sample, initial: { allowedEffects: "none" } }], "allowedEffects"],
    [[{ ...sample, initial: { allowedEfects: [] } }], "allowedEfects"],
    [[{ ...sample, steps: [{ ...check, allowedTarget: ["Manual"] }] }], "allowedTarget"],
    [[{ ...sample, steps: [{ ...check, status: "skip" }] }], "status"],
    [[{ ...sample, steps: [check, { event: { type: "NO_SUCH_EVENT" } }] }], "invalid-event"],
    [[{ ...sample, steps: [{ event: { type: "CHECK" } }] }], "invalid-event"],
    [[{ ...sample, steps: [{ event: { type: "RESET" }, advanceMs: 1 }] }], "invalid-arguments"],
  ] as const) {
    const report = await validate(policy, scenarios as unknown as HostScenario[])
    expect(report.diagnostics, JSON.stringify(report)).toContainEqual(
      expect.objectContaining({
        code: "host-protocol-unchecked",
        message: expect.stringContaining(cause),
      }),
    )
  }
  expect(calls).toBe(0)
  const rules = "machine Policy { ruleset r -> boolean { _ => true } }"
  expect((await validate(rules, [{ steps: [] }])).diagnostics).toContainEqual(
    expect.objectContaining({
      code: "host-protocol-unchecked",
      message: expect.stringContaining("unsupported-feature"),
    }),
  )
  const failedStatic = await browser.validateStatechartSource(policy, {
    contract: { initial: "Missing", scenarios: [{ steps: [] }] },
  })
  expect(failedStatic.diagnostics.filter((d) => d.severity === "error").map((d) => d.code)).toEqual(
    ["host-initial"],
  )
})

test("a failed actor is not a successful observation of the previous state", async () => {
  const model = policy.replace("event.amount <= ctx.limit", "10 / event.amount <= ctx.limit")
  const report = await validate(model, [
    {
      ...sample,
      steps: [
        {
          event: { type: "CHECK", amount: 0 },
          allowedTargets: ["Ready"],
        },
      ],
    },
  ])
  expect(report.diagnostics.filter((d) => d.severity === "error")).toMatchObject([
    {
      code: "host-protocol-status",
      message: expect.stringContaining("step 1"),
    },
  ])
  expect(report.diagnostics.find((d) => d.severity === "error")?.message).toContain("error")
})

test("ordinary replay work limits also bound protocol checks", async () => {
  const source = `machine Loop {
    events { GO } internalEvents { AGAIN } initial A
    state A { on GO / raise AGAIN on AGAIN / raise AGAIN }
  }`
  const report = await validate(source, [
    { steps: [{ event: { type: "GO" }, allowedTargets: ["A"] }] },
  ])
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "host-protocol-unchecked",
      message: expect.stringContaining("machine-steps"),
    }),
  )
})

test("the root declaration and settled startup target are independent, including default guards", async () => {
  const source = `machine Routed {
    events { GO }
    actions { send(n: number) }
    guards { enabled { true } }
    ruleset route -> boolean { _ => true }
    initial Choose
    choice Choose { match route { _ => Ready } }
    state Ready { on GO [guard enabled] -> Accepted / send(1) }
    final Accepted
  }`
  const run = {
    initial: startup,
    steps: [
      {
        event: { type: "GO" },
        allowedTargets: ["Accepted"],
        allowedEffects: ["send"],
        status: "done",
      },
    ],
  } satisfies HostScenario
  const report = await browser.validateStatechartSource(source, {
    contract: { initial: "Choose", scenarios: [run] },
  })
  assert(report.ok, JSON.stringify(report.diagnostics))
  const wrong = await validate(source, [{ ...run, initial: { allowedTargets: ["Choose"] } }])
  expect(wrong.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "host-protocol-target",
      message: expect.stringContaining("Ready"),
    }),
  )
})

test("a later timer error preserves effects already observed in the same advance", async () => {
  const source = `machine Scheduled {
    actions { write }
    context { denominator: number = 0 }
    ruleset check -> boolean { 10 / ctx.denominator > 0 => true _ => false }
    initial A
    state A { after 1ms / write after 2ms [ruleset check] -> Done }
    final Done
  }`
  const report = await validate(source, [{ steps: [{ advanceMs: 2, allowedEffects: [] }] }])
  const errors = report.diagnostics.filter((d) => d.severity === "error")
  expect(errors).toContainEqual(
    expect.objectContaining({
      code: "host-protocol-status",
      message: expect.stringContaining("Division by zero"),
    }),
  )
  expect(errors).toContainEqual(
    expect.objectContaining({
      code: "host-protocol-effect",
      message: expect.stringContaining("write"),
      line: 6,
    }),
  )
})
