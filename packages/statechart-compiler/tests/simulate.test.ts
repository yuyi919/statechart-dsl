import { expect, test } from "vite-plus/test"
import { fromCallback, type AnyStateMachine } from "xstate"
import { simulate, type Observation } from "../evals/simulate.js"
import { STATECHART_EVAL_CASES } from "../evals/statechart.eval.js"
import { compileFixture } from "./compile-fixture.js"

test("DoorLock re-locks at 30 seconds and cancels the previous timer on LOCK", async () => {
  const door = STATECHART_EVAL_CASES.find((c) => c.id === "syn-01-minimal-fsm")!
  const { doorLockMachine } = await compileFixture<{ doorLockMachine: AnyStateMachine }>(
    door.referenceCode,
  )
  const locked = { state: "locked", calls: [] }
  const unlocked = { state: "unlocked", calls: [] }
  const unlock = { event: { type: "UNLOCK" }, expected: unlocked }
  const boundary = [
    { advanceMs: 29999, expected: unlocked },
    { advanceMs: 1, expected: locked },
  ]
  const run = () =>
    simulate(() => doorLockMachine, locked, [
      unlock,
      ...boundary,
      unlock,
      { advanceMs: 10000, expected: unlocked },
      { event: { type: "LOCK" }, expected: locked },
      unlock,
      { advanceMs: 20000, expected: unlocked }, // cancelled deadline
      { advanceMs: 9999, expected: unlocked },
      { advanceMs: 1, expected: locked },
    ])
  const result = run()
  expect(result.divergence).toBeUndefined()
  expect(run()).toStrictEqual(result)
  expect(() =>
    simulate(() => doorLockMachine, locked, [{ advanceMs: -1, expected: locked }]),
  ).toThrow(RangeError)
})

const gate = `machine Gate {
  events { OPEN(allowed: boolean) CLOSE }
  guards { blocked permit(allowed: boolean) }
  actions { leave audit notify enter }
  actors { monitor: Promise<string> }
  initial closed
  state closed {
    exit leave
    on OPEN [blocked] -> closed
    on OPEN [permit(event.allowed)] -> opened / audit, notify
  }
  state opened {
    entry enter
    invoke monitor { onDone -> closed }
    on CLOSE -> closed
  }
}`

test("guard, exit, transition, entry and offline actor calls report the first divergent step", async () => {
  const { gateMachine } = await compileFixture<{ gateMachine: AnyStateMachine }>(gate)
  const fixture = (record: (name: string) => void) =>
    gateMachine.provide({
      guards: {
        blocked: () => {
          record("blocked:false")
          return false
        },
        permit: (_: unknown, params: { allowed: boolean }) => {
          record("permit:" + params.allowed)
          return params.allowed
        },
      },
      actions: {
        leave: () => record("leave"),
        audit: () => record("audit"),
        notify: () => record("notify"),
        enter: () => record("enter"),
      },
      actors: {
        monitor: fromCallback(() => {
          record("monitor")
          return () => record("stop")
        }),
      },
    })
  const closed = { state: "closed", calls: [] }
  const denied = { state: "closed", calls: ["blocked:false", "permit:false"] }
  const opened = {
    state: "opened",
    calls: ["blocked:false", "permit:true", "leave", "audit", "notify", "enter", "monitor"],
  }
  const run = (expected: Observation) =>
    simulate(fixture, closed, [
      { event: { type: "OPEN", allowed: false }, expected: denied },
      { event: { type: "OPEN", allowed: true }, expected },
      { event: { type: "CLOSE" }, expected: { state: "closed", calls: ["stop"] } },
    ])
  expect(run(opened).divergence).toBeUndefined()
  for (const wrong of [
    { ...opened, state: "closed" },
    { ...opened, calls: ["permit:true", "blocked:false", ...opened.calls.slice(2)] },
    {
      ...opened,
      calls: ["blocked:false", "permit:true", "leave", "notify", "audit", "enter", "monitor"],
    },
  ]) {
    expect(run(wrong)).toStrictEqual({
      trace: [closed, denied, opened],
      divergence: { step: 2, expected: wrong, actual: opened },
    })
  }
})

test("a single clock advance visits intermediate deadlines like split advances", async () => {
  const { chainMachine } = await compileFixture<{ chainMachine: AnyStateMachine }>(`machine Chain {
    initial a
    state a { after 100ms -> b }
    state b { after 100ms -> c }
    final c
  }`)
  const a = { state: "a", calls: [] }
  const b = { state: "b", calls: [] }
  const c = { state: "c", calls: [] }
  const split = simulate(() => chainMachine, a, [
    { advanceMs: 100, expected: b },
    { advanceMs: 100, expected: c },
  ])
  const single = simulate(() => chainMachine, a, [{ advanceMs: 200, expected: c }])
  expect(split.divergence).toBeUndefined()
  expect(single.divergence).toBeUndefined()
  expect(single.trace.at(-1)).toStrictEqual(split.trace.at(-1))
  expect(() =>
    simulate(() => chainMachine, a, [
      { advanceMs: Number.MAX_SAFE_INTEGER, expected: c },
      { advanceMs: 1, expected: c },
    ]),
  ).toThrow(RangeError)
})

test("zero-delay cycles stop at the timer budget", async () => {
  const { cycleMachine } = await compileFixture<{ cycleMachine: AnyStateMachine }>(`machine Cycle {
    initial a
    state a { after 0ms -> b }
    state b { after 0ms -> a }
  }`)
  const initial = { state: "a", calls: [] }
  expect(() =>
    simulate(() => cycleMachine, initial, [{ advanceMs: 0, expected: initial }]),
  ).toThrow("Timer limit")
})
