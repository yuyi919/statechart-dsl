import { assert, expect, test } from "vite-plus/test"
import { createActor, initialTransition, SimulatedClock, transition } from "xstate"
import * as browser from "../../src/browser.js"
import * as node from "../../src/index.js"

const gate = `machine Gate {
  events { CHECK(n: number) TRY }
  guards { bypass }
  actions { remember }
  ruleset boot -> boolean { _ => true }
  ruleset positive(event: CHECK) -> boolean { event.n > 0 => true _ => false }
  ruleset blocked -> boolean { _ => false }
  ruleset skipped -> boolean { _ => true }
  ruleset route(event: CHECK) -> string { event.n > 0 => "allow" _ => "deny" }
  initial Start
  choice Start { match boot { true => Ready | false => Denied } }
  state Ready {
    on TRY [ruleset blocked and ruleset skipped] -> Denied
    on CHECK [guard bypass] -> Allowed / remember
    on CHECK [ruleset positive(event) and ruleset blocked and ruleset skipped] -> Denied
    on CHECK [not ruleset positive(event)] -> Denied
    on CHECK -> match route(event) {
      "allow" if event.n < 0 => Denied
      | "allow" => Allowed / remember
      | _ => Denied
    }
  }
  final Allowed
  final Denied
}`
const check = { type: "CHECK", n: 2 }
const attempt = { type: "TRY" }
const hits = (trace: node.LiveRuleTrace) =>
  trace.rules.map(({ ruleset, value, matchedArms }) => [
    ruleset,
    value,
    matchedArms.map(({ ruleId }) => ruleId),
  ])

for (const [entry, api] of [
  ["node", node],
  ["browser", browser],
] as const) {
  test.each([false, true])(
    `${entry} reports only executed rules for the same target (bypass=%s)`,
    async (bypass) => {
      const observed: browser.LiveRuleTrace[] = []
      let actions = 0
      const loaded = await api.loadLiveMachine(gate, {
        version: 17,
        guards: { bypass: () => bypass },
        actions: { remember: () => actions++ },
        onRuleTrace(trace) {
          observed.push(trace)
        },
      })
      assert(loaded.ok, JSON.stringify(loaded.diagnostics))
      const { machine } = loaded
      const [initial] = initialTransition(machine)
      const [ignored] = transition(machine, initial, attempt)
      const [next] = transition(machine, ignored, check)
      expect(ignored).toBe(initial)
      expect(next.value).toBe("Allowed")
      expect(actions).toBe(0)
      const actor = createActor(machine).start()
      const ready = actor.getSnapshot()
      actor.send(attempt)
      actor.send(check)
      expect(actor.getSnapshot().value).toBe("Allowed")
      expect(actions).toBe(1)
      const replay = await api.simulateStatechartSource(gate, {
        guards: { bypass },
        traceRules: true,
        steps: [{ event: attempt }, { event: check }],
      })
      assert(replay.ok)
      expect(observed).toHaveLength(6)
      for (const [i, trace] of observed.entries()) {
        expect(trace.actorRef).toBe(i < 3 ? null : actor)
        expect(trace.machineName).toBe("Gate")
        expect(trace.version).toBe(17)
        expect(trace.event.type).toBe(["xstate.init", "TRY", "CHECK"][i % 3])
        expect(trace.outcome).toBe(i % 3 === 1 ? "unhandled" : i < 3 ? "computed" : "committed")
        assert(trace.outcome !== "error")
        expect(trace.snapshot).toBe([initial, ignored, next, ready, ready, actor.getSnapshot()][i])
        expect(trace.rules.map(({ ruleset, value }) => ({ ruleset, value }))).toEqual(
          replay.trace[i % 3]?.rules,
        )
        expect(Object.isFrozen(trace.rules)).toBe(true)
        expect(trace.rules.every((r) => Object.isFrozen(r.facts))).toBe(true)
      }
      expect(hits(observed[0]!)).toEqual([["boot", true, ["boot#0"]]])
      expect(hits(observed[1]!)).toEqual([["blocked", false, ["blocked#0"]]])
      expect(hits(observed[2]!)).toEqual(
        bypass
          ? []
          : [
              ["positive", true, ["positive#0"]],
              ["blocked", false, ["blocked#0"]],
              ["positive", true, ["positive#0"]],
              ["route", "allow", ["route#0"]],
            ],
      )
      expect(observed.slice(3).map(hits)).toEqual(observed.slice(0, 3).map(hits))
      actor.stop()
    },
  )
}

const nested = `machine Nested {
  events { OUTER INNER PROBE }
  guards { visit }
  actions { later }
  ruleset first -> boolean { _ => true }
  ruleset second -> boolean { _ => true }
  ruleset probe -> boolean { _ => true }
  initial Ready
  state Ready {
    on OUTER [ruleset first and guard visit and ruleset first] -> Ready / later
    on INNER [ruleset second] -> Ready
    on PROBE [ruleset probe] -> Ready
  }
}`

test("can, check, nested actors, pure calls and queued events have independent frames", async () => {
  const observed: node.LiveRuleTrace[] = []
  const inner = { type: "INNER" }
  const probe = { type: "PROBE" }
  const loaded = await node.loadLiveMachine(nested, {
    guards: {
      visit() {
        const before = a.getSnapshot()
        before.can(probe)
        before.check(probe)
        b.send(inner)
        transition(loadedMachine, before, inner)
        return true
      },
    },
    actions: { later: () => a.send(inner) },
    onRuleTrace(trace) {
      observed.push(trace)
    },
  })
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const loadedMachine = loaded.machine
  const a = createActor(loadedMachine).start()
  const b = createActor(loadedMachine).start()
  observed.length = 0
  expect(a.getSnapshot().can(probe)).toBe(true)
  a.send({ type: "OUTER" })
  b.getSnapshot().can(probe)
  a.stop()
  b.stop()
  expect(
    observed.map((t) => [
      t.actorRef === a ? "a" : t.actorRef === b ? "b" : "pure",
      t.outcome,
      t.rules.map((r) => r.ruleset),
    ]),
  ).toEqual([
    ["b", "committed", ["second"]],
    ["pure", "computed", ["second"]],
    ["a", "committed", ["first", "first"]],
    ["a", "committed", ["second"]],
  ])
})

test("evaluation failures keep the completed prefix and never invent a hit for the failed table", async () => {
  const risky = `machine Risk {
    events { GO(n: number) }
    ruleset begin -> boolean { _ => true }
    ruleset divide(event: GO) -> boolean { 1 / event.n > 0 => true _ => false }
    initial A
    state A { on GO [ruleset begin and ruleset divide(event)] -> B }
    final B
  }`
  const observed: node.LiveRuleTrace[] = []
  const loaded = await node.loadLiveMachine(risky, {
    onRuleTrace(trace) {
      observed.push(trace)
    },
  })
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const [s] = initialTransition(loaded.machine)
  const actor = createActor(loaded.machine).start()
  actor.subscribe({ error: () => {} })
  observed.length = 0
  const errorEvent = { type: "GO", n: 0 }
  expect(() => transition(loaded.machine, s, errorEvent)).toThrow(/Division by zero/)
  actor.send(errorEvent)
  expect(actor.getSnapshot().status).toBe("error")
  expect(observed).toHaveLength(2)
  for (const t of observed) {
    expect(t.outcome).toBe("error")
    assert(t.outcome === "error")
    expect(t.failedRuleset).toBe("divide")
    expect(String(t.error)).toMatch(/Division by zero/)
    expect(hits(t)).toEqual([["begin", true, ["begin#0"]]])
  }
  transition(loaded.machine, s, { type: "GO", n: 1 })
  expect(observed.at(-1)?.outcome).toBe("computed")
  expect(hits(observed.at(-1)!)).toEqual([
    ["begin", true, ["begin#0"]],
    ["divide", true, ["divide#0"]],
  ])
})

test("the actor reports a throwing action as a failure even after a successful selection", async () => {
  const observed: node.LiveRuleTrace[] = []
  const failure = new Error("cannot record")
  const loaded = await node.loadLiveMachine(gate, {
    guards: { bypass: () => false },
    actions: {
      remember: () => {
        throw failure
      },
    },
    onRuleTrace(trace) {
      observed.push(trace)
      throw new Error("observer failure")
    },
  })
  assert(loaded.ok)
  const actor = createActor(loaded.machine).start()
  actor.subscribe({ error: () => {} })
  actor.send(check)
  const t = observed.at(-1)!
  expect(actor.getSnapshot().error).toBe(failure)
  expect(t.outcome).toBe("error")
  assert(t.outcome === "error")
  expect(t.error).toBe(failure)
  expect(t.failedRuleset).toBeUndefined()
  expect(hits(t).at(-1)).toEqual(["route", "allow", ["route#0"]])
})

test("hot replacement and rollback keep observations with the machine that ran", async () => {
  const observed: node.LiveRuleTrace[] = []
  const source = `machine Policy {
    events { GO }
    ruleset allow -> boolean { _ => true }
    initial A
    state A { on GO [ruleset allow] -> A on GO -> B }
    state B
  }`
  const store = browser.createLiveMachineStore({
    onRuleTrace(trace) {
      observed.push(trace)
    },
  })
  const one = await store.apply(source)
  assert(one.ok, JSON.stringify(one.diagnostics))
  const old = createActor(one.machine).start()
  const two = await store.apply(source.replace("true", "false"))
  assert(two.ok)
  const fresh = createActor(two.machine).start()
  const go = { type: "GO" }
  observed.length = 0
  old.send(go)
  expect(store.rollback()).toBe(one.bundle)
  fresh.send(go)
  old.send(go)
  expect(fresh.getSnapshot().value).toBe("B")
  expect(old.getSnapshot().value).toBe("A")
  old.stop()
  fresh.stop()
  expect(observed.map((t) => [t.version, t.outcome, t.rules[0]?.value])).toEqual([
    [1, "committed", true],
    [2, "committed", false],
    [1, "committed", true],
  ])
})

test("tracing adds no input reads or actions and standalone evaluation produces no trace", async () => {
  const observed: node.LiveRuleTrace[] = []
  async function exercise(enabled: boolean) {
    let reads = 0
    let calls = 0
    let actions = 0
    const options: browser.LiveMachineBindings = {
      guards: {
        bypass() {
          calls++
          return false
        },
      },
      actions: { remember: () => actions++ },
      ...(enabled && { onRuleTrace: (t: node.LiveRuleTrace) => observed.push(t) }),
    }
    const loaded = await browser.loadLiveMachine(gate, options)
    assert(loaded.ok)
    const event = {
      type: "CHECK",
      get n() {
        reads++
        return 2
      },
    }
    const actor = createActor(loaded.machine).start()
    actor.send(event)
    const [s] = initialTransition(loaded.machine)
    const [next] = transition(loaded.machine, s, event)
    actor.stop()
    loaded.rules.evaluateRuleset("route", { context: {}, event: check })
    return { reads, calls, actions, state: next.value }
  }
  const normal = await exercise(false)
  expect(normal).toMatchObject({ calls: 2, actions: 1, state: "Allowed" })
  expect(observed).toHaveLength(0)
  expect(await exercise(true)).toEqual(normal)
  expect(observed).toHaveLength(4)
})

test("startup rules report the result at start, including an entry action failure", async () => {
  const observed: node.LiveRuleTrace[] = []
  const failure = new Error("entry")
  const loaded = await node.loadLiveMachine(
    gate.replace("state Ready {", "state Ready { entry remember"),
    {
      guards: { bypass: () => false },
      actions: {
        remember: () => {
          throw failure
        },
      },
      onRuleTrace(trace) {
        observed.push(trace)
      },
    },
  )
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const actor = createActor(loaded.machine)
  actor.subscribe({ error: () => {} })
  expect(observed).toHaveLength(0)
  actor.start()
  expect(actor.getSnapshot().error).toBe(failure)
  expect(observed).toHaveLength(1)
  expect(observed[0]?.outcome).toBe("error")
  expect(hits(observed[0]!)).toEqual([["boot", true, ["boot#0"]]])
})

test("a match with multiple contributions and a raised event share a single ordered trace", async () => {
  const source = `machine Meter {
    context { n: number = 0 }
    events { ADD(n: number) }
    internalEvents { FLUSH }
    ruleset score(event: ADD) strategy sum -> number {
      | event.n > ctx.n => 3
      | event.n > 2 => 4
    }
    ruleset ready -> boolean { ctx.n > 0 => true _ => false }
    initial A
    state A {
      on ADD -> match score(event) { _ => B assign { n = event.n } / raise FLUSH }
    }
    state B { on FLUSH [ruleset ready] -> Done }
    final Done
  }`
  const observed: node.LiveRuleTrace[] = []
  const loaded = await node.loadLiveMachine(source, { onRuleTrace: (t) => observed.push(t) })
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const event = { type: "ADD", n: 3 }
  const [s] = initialTransition(loaded.machine)
  const actor = createActor(loaded.machine).start()
  observed.length = 0
  transition(loaded.machine, s, event)
  actor.send(event)
  expect(observed).toHaveLength(2)
  for (const trace of observed) {
    expect(trace.event).toBe(event)
    assert(trace.outcome !== "error")
    expect(trace.snapshot.value).toBe("Done")
    expect(hits(trace)).toEqual([
      ["score", 7, ["score#0", "score#1"]],
      ["ready", true, ["ready#0"]],
    ])
    expect(trace.rules[0]?.matchedArms).toMatchObject([
      { armIndex: 0, wildcard: false, result: 3 },
      { armIndex: 1, wildcard: false, result: 4 },
    ])
  }
  actor.stop()
})

test("invalid observers reject an edit and admission runs before reading the observer", async () => {
  const source = "machine M { initial A state A }"
  let reads = 0
  const store = node.createLiveMachineStore({
    contract: { machineName: "M" },
    get onRuleTrace() {
      reads++
      return reads === 1 ? () => {} : (42 as never)
    },
  })
  const first = await store.apply(source)
  assert(first.ok)
  expect((await store.apply(source.replace(" M ", " N "))).ok).toBe(false)
  expect(reads).toBe(1)
  expect(await store.apply(source)).toMatchObject({
    ok: false,
    errors: [{ code: "invalid-arguments" }],
  })
  expect(store.getCurrent()).toBe(first.bundle)
})

test("a timer can trigger a nested send from its observer without losing either commit", async () => {
  const source = `machine Timed {
    events { NEXT }
    ruleset due -> boolean { _ => true }
    ruleset done -> boolean { _ => true }
    initial Waiting
    state Waiting { after 5ms [ruleset due] -> Ready }
    state Ready { on NEXT [ruleset done] -> Finished }
    final Finished
  }`
  const observed: node.LiveRuleTrace[] = []
  const loaded = await browser.loadLiveMachine(source, {
    onRuleTrace(t) {
      observed.push(t)
      if (t.rules[0]?.ruleset === "due") {
        t.actorRef?.send({ type: "NEXT" })
        throw new Error("unavailable observer")
      }
    },
  })
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const clock = new SimulatedClock()
  const actor = createActor(loaded.machine, { clock }).start()
  clock.increment(4)
  expect(observed).toHaveLength(1)
  clock.increment(1)
  expect(actor.getSnapshot().value).toBe("Finished")
  expect(observed.map((t) => [t.outcome, t.rules[0]?.ruleset])).toEqual([
    ["committed", undefined],
    ["committed", "due"],
    ["committed", "done"],
  ])
  actor.stop()
})
