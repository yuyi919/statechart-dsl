import { expect, test } from "vite-plus/test"
import type { AnyStateMachine } from "xstate"
import { simulate, type Observation } from "../evals/simulate.js"
import { STATECHART_EVAL_CASES } from "../evals/statechart.eval.js"
import { compileFixture } from "./compile-fixture.js"

type Factory = (impl: Record<string, never>) => AnyStateMachine

test("DoorLock re-locks at 30 seconds and cancels the previous timer on LOCK", async () => {
  const door = STATECHART_EVAL_CASES.find((c) => c.id === "syn-01-minimal-fsm")!
  const { implementDoorLock } = await compileFixture<{ implementDoorLock: Factory }>(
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
    simulate(() => implementDoorLock({}), locked, [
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
    simulate(() => implementDoorLock({}), locked, [{ advanceMs: -1, expected: locked }]),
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
    on OPEN [guard blocked] -> closed
    on OPEN [guard permit(event.allowed)] -> opened / audit, notify
  }
  state opened {
    entry enter
    invoke monitor { onDone -> closed }
    on CLOSE -> closed
  }
}`

test("guard, exit, transition, entry and offline actor calls report the first divergent step", async () => {
  const { implementGate } = await compileFixture<{
    implementGate(
      this: void,
      impl: {
        guards: { blocked(): boolean; permit(allowed: boolean): boolean }
        actions: Record<"leave" | "audit" | "notify" | "enter", () => void>
        actors: { monitor(signal: AbortSignal): Promise<string> }
      },
    ): AnyStateMachine
  }>(gate)
  const fixture = (record: (name: string) => void) =>
    implementGate({
      guards: {
        blocked: () => {
          record("blocked:false")
          return false
        },
        permit: (allowed) => {
          record("permit:" + allowed)
          return allowed
        },
      },
      actions: {
        leave: () => record("leave"),
        audit: () => record("audit"),
        notify: () => record("notify"),
        enter: () => record("enter"),
      },
      actors: {
        monitor(signal) {
          record("monitor")
          return new Promise<string>((resolve) => {
            signal.addEventListener("abort", () => {
              record("stop")
              resolve("cancelled")
            })
          })
        },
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
  const { implementChain } = await compileFixture<{ implementChain: Factory }>(`machine Chain {
    initial a
    state a { after 100ms -> b }
    state b { after 100ms -> c }
    final c
  }`)
  const a = { state: "a", calls: [] }
  const b = { state: "b", calls: [] }
  const c = { state: "c", calls: [] }
  const split = simulate(() => implementChain({}), a, [
    { advanceMs: 100, expected: b },
    { advanceMs: 100, expected: c },
  ])
  const single = simulate(() => implementChain({}), a, [{ advanceMs: 200, expected: c }])
  expect(split.divergence).toBeUndefined()
  expect(single.divergence).toBeUndefined()
  expect(single.trace.at(-1)).toStrictEqual(split.trace.at(-1))
  expect(simulate(() => implementChain({}), undefined, [{ advanceMs: 200 }])).toEqual(single)
  expect(() =>
    simulate(() => implementChain({}), undefined, [{ advanceMs: 100 }, { advanceMs: 100 }], {
      maxTimers: 1,
    }),
  ).toThrow("Timer limit")
  expect(() =>
    simulate(() => implementChain({}), a, [
      { advanceMs: Number.MAX_SAFE_INTEGER, expected: c },
      { advanceMs: 1, expected: c },
    ]),
  ).toThrow(RangeError)
})

test("zero-delay cycles stop at the timer budget", async () => {
  const { implementCycle } = await compileFixture<{ implementCycle: Factory }>(`machine Cycle {
    initial a
    state a { after 0ms -> b }
    state b { after 0ms -> a }
  }`)
  const initial = { state: "a", calls: [] }
  expect(() =>
    simulate(() => implementCycle({}), initial, [{ advanceMs: 0, expected: initial }]),
  ).toThrow("Timer limit")
})

test("one advance honors the caller's full timer budget and skips cancelled callbacks", async () => {
  const { implementClock } = await compileFixture<{ implementClock: Factory }>(`machine Clock {
    initial A
    state A { after 1ms -> B after 2ms -> Cancelled }
    state B { after 1ms -> A }
    final Cancelled
  }`)
  const fixture = () => implementClock({})
  const maxTimers = 10_001
  const steps = [{ advanceMs: maxTimers }]
  expect(simulate(fixture, undefined, steps, { maxTimers }).trace.at(-1)?.state).toBe("B")
  expect(() => simulate(fixture, undefined, steps)).toThrow("Timer limit")
  for (const invalid of [NaN, Infinity, 0.5, -1]) {
    expect(() => simulate(fixture, undefined, [], { maxTimers: invalid })).toThrow(RangeError)
  }
})
