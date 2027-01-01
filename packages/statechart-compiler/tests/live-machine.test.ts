import { assert, expect, test } from "vite-plus/test"
import { createActor, type AnyStateMachine } from "xstate"
import * as browser from "../src/browser.js"
import * as node from "../src/index.js"

const source = `machine Gate {
  input { limit: number }
  context { limit: number = input.limit seen: number = 0 }
  events { SUBMIT(amount: number) }
  guards { online }
  actions { log(n: number) }
  ruleset route(event: SUBMIT) -> string {
    | event.amount > ctx.limit => "review"
    | _ => "allow"
  }
  initial Ready
  state Ready {
    on SUBMIT [not guard online] -> Offline
    on SUBMIT -> match route(event) {
      | "review" => Review
      | _ => Approved assign { seen = event.amount } / log(event.amount)
    }
  }
  final Approved
  final Review
  final Offline
}`
const contract = {
  machineName: "Gate",
  events: { SUBMIT: { amount: "number" } },
  rulesets: { route: { returnType: "string", eventDomain: ["SUBMIT"], hasWildcard: true } },
}
const submit = { type: "SUBMIT", amount: 5 }
const bindings = {
  contract,
  actions: { log: () => {} },
  guards: { online: () => true },
  input: { limit: 5 },
}

test("both public entries expose the same live machines and offline tools", () => {
  for (const name of [
    "RuleStepLimitError",
    "loadLiveMachine",
    "createLiveMachineStore",
    "simulateStatechartSource",
    "testStatechartSource",
  ] as const) {
    expect(browser[name]).toBeTypeOf("function")
    expect(node[name]).toBe(browser[name])
  }
})

test("the machine, host and public rule handle agree, with isolated per-actor inputs", async () => {
  const log: unknown[][] = []
  const result = await browser.loadLiveMachine(source, {
    ...bindings,
    actions: { log: (...args) => log.push(args) },
  })
  assert(result.ok)
  expect(result.machine).toBe(result.bundle.machine)
  expect(result.rules).toBe(result.bundle.rules)
  expect(result.bundle.machineName).toBe("Gate")
  expect(result.bundle.mermaid).toContain("Approved")
  expect(result.bundle.contracts.events[0]?.input[0]?.type).toBe("number")
  const first = createActor(result.machine).start()
  const second = createActor(result.machine, { input: { limit: 4 } }).start()
  const rule = (actor: typeof first) =>
    result.rules.evaluateRuleset("route", {
      context: actor.getSnapshot().context,
      event: submit,
    }).value
  expect(rule(first)).toBe("allow")
  expect(rule(second)).toBe("review")
  for (const actor of [first, second]) actor.send(submit)
  expect(first.getSnapshot()).toMatchObject({ value: "Approved", context: { seen: 5 } })
  expect(second.getSnapshot()).toMatchObject({ value: "Review", context: { seen: 0 } })
  expect(log).toEqual([[5, { context: { seen: 0, limit: 5 }, event: submit }]])
  first.stop()
  second.stop()
})

test("a failed edit cannot advance the version, replace a machine or consume history", async () => {
  const store = browser.createLiveMachineStore({ ...bindings, maxHistory: 1 })
  expect(store.snapshot()).toMatchObject({ current: null, historyDepth: 0, version: 0 })
  const changed = source.replace("> ctx.limit", ">= ctx.limit")
  const [one, invalid, two] = await Promise.all([
    store.apply(source),
    store.apply("// nothing"),
    store.apply(changed),
  ])
  assert(one.ok && !invalid.ok && two.ok)
  expect(two.bundle.version).toBe(2)
  const read = (machine: AnyStateMachine) => {
    const actor = createActor(machine).start()
    actor.send(submit)
    const value = actor.getSnapshot().value
    actor.stop()
    return value
  }
  expect(read(two.machine)).toBe("Review")
  for (const bad of [
    "machine Bad {",
    source.replace("actions {", "actions { missing "),
    source.replace("amount: number", "amount: string"),
    source.replace("limit: number }", "limit: string }"),
  ]) {
    const failure = await store.apply(bad)
    assert(!failure.ok)
    expect(store.snapshot().lastDiagnostics).toBe(failure.diagnostics)
    expect(store.getCurrent()).toBe(two.bundle)
    expect(store.snapshot().historyDepth).toBe(1)
  }
  expect(store.rollback()).toBe(one.bundle)
  expect(read(store.getCurrent()!.machine)).toBe("Approved")
  expect(store.snapshot().version).toBe(2)
  const three = await store.apply(changed)
  assert(three.ok)
  expect(three.rules.version).toBe(3)
  await store.apply(source)
  expect(store.rollback()).toBe(three.bundle)
  const unchanged = store.snapshot()
  expect(store.rollback()).toBeNull()
  expect(store.snapshot()).toEqual(unchanged)
  expect(Object.isFrozen(store.snapshot())).toBe(true)
})

test("a host contract is opt-in and checks exact payloads, domains, return types and fallbacks", async () => {
  const policy = `machine Gate {
    events { SUBMIT(amount: number) }
    ruleset route(event: SUBMIT) -> string { _ => "ok" }
    initial Ready state Ready { on SUBMIT -> Ready }
  }`
  for (const [candidate, code] of [
    ["// nothing", "host-machine-count"],
    [policy + " machine Extra {}", "host-machine-count"],
    [policy.replace("Gate", "Other"), "host-machine-name"],
    [policy.replace("amount: number", "amount: string"), "host-event"],
    [policy.replace("amount: number", "amount: number, flag: boolean"), "host-event"],
    [policy.replace("route", "other"), "host-ruleset"],
    [policy.replace("(event: SUBMIT)", ""), "host-ruleset"],
    [policy.replace('string { _ => "ok"', "number { _ => 1"), "host-ruleset"],
    [policy.replace("_ =>", "event.amount > 0 =>"), "host-ruleset"],
  ] as const) {
    expect((await browser.validateStatechartSource(candidate)).ok, candidate).toBe(true)
    const report = await browser.validateStatechartSource(candidate, { contract })
    expect(report.ok, candidate).toBe(false)
    expect(report.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error" }))
    expect((await browser.outlineStatechartSource(candidate, { contract })).diagnostics).toEqual(
      report.diagnostics,
    )
  }
  expect((await browser.validateStatechartSource(policy, { contract })).ok).toBe(true)
})

test("the diagnostic for a comparison in a transition guard names both legal alternatives", async () => {
  const bad = source.replace("not guard online", "event.amount == ctx.limit")
  const report = await browser.validateStatechartSource(bad)
  const line = bad.split("\n").findIndex((l) => l.includes("=="))
  const column = bad.split("\n")[line]!.indexOf("==") + 1
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({
      severity: "error",
      code: "transition-guard-comparison",
      line: line + 1,
      column,
      endColumn: column + 2,
      message: expect.stringMatching(/predicate.*ruleset/),
    }),
  )
  expect((await browser.validateStatechartSource(source + "\n// [event.x == ctx.x]")).ok).toBe(true)
})

test("a live host validates default and per-actor input and rejects invalid public sends", async () => {
  for (const input of [{}, { limit: "5" }, { limit: Infinity }, { limit: 5, extra: true }]) {
    const result = await browser.loadLiveMachine(source, { ...bindings, input })
    assert(!result.ok)
    expect(result.errors[0]?.code).toBe("invalid-input")
  }
  const { input: _, ...host } = bindings
  const loaded = await browser.loadLiveMachine(source, host)
  assert(loaded.ok)
  const { bundle, machine } = loaded
  expect(() => bundle.validateInput({})).toThrow(/input.limit/)
  expect(() => bundle.validateEvent({ type: "SUBMIT", amount: null })).toThrow(/event.amount/)
  expect(() => bundle.validateEvent({ type: "xstate.init" })).toThrow(/public event/)
  for (const input of [undefined, { limit: false }]) {
    const actor = createActor(machine, { input })
    const errors: unknown[] = []
    actor.subscribe({ error: (error) => errors.push(error) })
    actor.start()
    expect(actor.getSnapshot().status).toBe("error")
    expect(errors).toEqual([expect.objectContaining({ code: "invalid-input" })])
    actor.stop()
  }
  const actor = createActor(machine, { input: { limit: 5 } }).start()
  for (const event of [
    { type: "SUBMIT" },
    { type: "SUBMIT", amount: "1" },
    { type: "SUBMIT", amount: NaN },
    { type: "PRIVATE" },
  ]) {
    actor.send(event)
    expect(actor.getSnapshot()).toMatchObject({
      status: "active",
      value: "Ready",
      context: { seen: 0 },
    })
  }
  actor.send(submit)
  expect(actor.getSnapshot().value).toBe("Approved")
  actor.stop()
})

test("only valid host callbacks satisfy the slots and compilation never calls implementations", async () => {
  const extended = source.replace(
    "actions {",
    "actors { fetch: string } delays { timeoutMs } actions {",
  )
  let calls = 0
  const host = {
    ...bindings,
    actors: {
      fetch: async () => {
        calls++
        return ""
      },
    },
    delays: {
      timeoutMs: () => {
        calls++
        return 0
      },
    },
    guards: {
      online: () => {
        calls++
        return true
      },
    },
    actions: {
      log: () => {
        calls++
      },
    },
  }
  expect((await browser.loadLiveMachine(extended, host)).ok).toBe(true)
  for (const [kind, slots] of Object.entries({
    actions: "log",
    guards: "online",
    actors: "fetch",
    delays: "timeoutMs",
  })) {
    for (const [group, code] of [
      [{}, "missing-binding"],
      [{ surprise: () => {} }, "invalid-arguments"],
      [{ [slots]: 7 }, "invalid-arguments"],
      [[], "invalid-arguments"],
      [Object.create({ [slots]: () => {} }), "missing-binding"],
      [Object.defineProperty({}, slots, { value: 0 }), "missing-binding"],
    ] as const) {
      const result = await browser.loadLiveMachine(extended, { ...host, [kind]: group })
      assert(!result.ok, kind)
      expect(result.errors[0]?.code).toBe(code)
      expect(result.errors[0]?.message).toContain(kind)
    }
  }
  expect(calls).toBe(0)
})

test("named selection, single-machine contracts and bounded work are independent", async () => {
  const small = `machine Counter {
    context { count: number = 0 }
    events { INC }
    guards { allowed { true } }
    initial S state S { on INC [guard allowed] assign { count = ctx.count + 1 } }
  }`
  const multiple = small + " machine Other { initial Start state Start {} }"
  for (const [options, code] of [
    [{}, "machine-required"],
    [{ machine: "Missing" }, "unknown-machine"],
    [{ machine: "Counter", contract: {} }, "host-machine-count"],
    [{ machine: "Counter", maxSteps: 0 }, "invalid-arguments"],
  ] as const) {
    const result = await browser.loadLiveMachine(multiple, options)
    assert(!result.ok)
    expect(result.errors[0]?.code).toBe(code)
  }
  const result = await browser.loadLiveMachine(multiple, { machine: "Counter", maxSteps: 12 })
  assert(result.ok, JSON.stringify(result.diagnostics))
  const actor = createActor(result.machine).start()
  for (let n = 0; n < 500; n++) actor.send({ type: "INC" })
  expect(actor.getSnapshot().context.count).toBe(500)
  actor.stop()
  const deny = await browser.loadLiveMachine(small, { guards: { allowed: () => false } })
  assert(deny.ok)
  const denied = createActor(deny.machine).start()
  denied.send({ type: "INC" })
  expect(denied.getSnapshot().context.count).toBe(0)
  denied.stop()
})

test("strict host admission checks fallback position, input, public names and optional domains", async () => {
  const policy = `machine Policy {
    input { enabled: boolean }
    events { A B }
    ruleset choose(event: A | B) -> string { event.type == "A" => "yes" | _ => "no" }
    ruleset countIf(event: Option<A>) -> boolean { Some(_) => true | None => false }
    initial Idle state Idle {}
  }`
  const expected: browser.HostContract = {
    input: { enabled: "boolean" },
    exact: true,
    events: { A: {}, B: {} },
    rulesets: {
      choose: {
        returnType: "string",
        eventDomain: ["B", "A"],
        hasWildcard: true,
        parameterType: null,
      },
      countIf: { returnType: "boolean", eventDomain: ["A"], optionalEvent: true },
    },
  }
  const validate = (source: string, contract = expected) =>
    browser.validateStatechartSource(source, { contract })
  const result = await validate(policy)
  expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
  for (const [candidate, code] of [
    [policy.replace("enabled: boolean", "enabled: string"), "host-input"],
    [policy.replace("A B", "A B C"), "host-event"],
    [
      policy.replace("initial Idle", "ruleset extra -> boolean { _ => true } initial Idle"),
      "host-ruleset",
    ],
    [
      policy.replace(
        'event.type == "A" => "yes" | _ => "no"',
        '_ => "no" | event.type == "A" => "yes"',
      ),
      "host-ruleset",
    ],
    [policy.replace('=> "no"', '=> "no" | _ => "extra"'), "host-ruleset"],
  ] as const) {
    expect((await browser.validateStatechartSource(candidate)).ok).toBe(true)
    const report = await validate(candidate)
    expect(report.ok, candidate).toBe(false)
    expect(report.diagnostics.some((d) => d.code === code)).toBe(true)
  }
  expect(
    (
      await validate(policy, {
        rulesets: { choose: { returnType: "string", eventDomain: ["A", "A"] } },
      })
    ).ok,
  ).toBe(false)
  expect(
    (
      await validate(policy, {
        rulesets: { countIf: { returnType: "boolean", eventDomain: ["A"] } },
      })
    ).ok,
  ).toBe(false)
})
