import { deepStrictEqual } from "node:assert"
import { readFileSync } from "node:fs"
import { assert, expect, test } from "vite-plus/test"
import {
  createActor,
  SimulatedClock,
  waitFor,
  type AnyStateMachine,
  type AnyEventObject,
} from "xstate"
import {
  loadLiveMachine,
  RuleStepLimitError,
  type LiveMachineBindings,
  type LiveMachineScope,
} from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"

type Factory = (bindings: LiveMachineBindings) => AnyStateMachine
type Command = AnyEventObject | number
type Log = unknown[]
const model = (name: string) =>
  readFileSync(new URL(`../../../examples/models/features/${name}.sc`, import.meta.url), "utf8")

// Only compile checked-in fixtures. Both paths start independent XState actors,
// including separate clocks, host state, and subscriptions.
async function compare<T>(
  source: string,
  exercise: (create: (bindings: LiveMachineBindings) => Promise<AnyStateMachine>) => Promise<T>,
) {
  const aot = await compileFixture<Record<string, Factory>>(source)
  const factory = aot["implement" + /machine\s+(\w+)/.exec(source)![1]]!
  const expected = await exercise(async (bindings) => factory(bindings))
  const actual = await exercise(async (bindings) => {
    const loaded = await loadLiveMachine(source, bindings)
    assert(loaded.ok, JSON.stringify(loaded.diagnostics))
    return loaded.machine
  })
  deepStrictEqual(actual, expected)
  return actual
}

function trajectory(
  source: string,
  commands: Command[],
  host: (log: Log) => LiveMachineBindings = () => ({}),
  input?: Record<string, unknown>,
) {
  return compare(source, async (create) => {
    const log: Log = []
    const clock = new SimulatedClock()
    const actor = createActor(await create(host(log)), { clock, input })
    actor.on("*", (event) => log.push(["emit", event]))
    actor.subscribe({ error: (error) => log.push(["error", String(error)]) })
    function read() {
      const snapshot = actor.getSnapshot()
      if (snapshot.status === "error")
        return { status: snapshot.status, error: String(snapshot.error), log: log.splice(0) }
      return {
        state: snapshot.value,
        inputs: snapshot.getInputs(),
        context: snapshot.context,
        status: snapshot.status,
        output: snapshot.output,
        log: log.splice(0),
      }
    }
    try {
      actor.start()
      const trace = [read()]
      for (const command of commands) {
        if (typeof command === "number") clock.increment(command)
        else actor.send(command)
        trace.push(read())
      }
      return trace
    } finally {
      actor.stop()
    }
  })
}

const flow = `machine Meter {
  input { start: number }
  context { total: number = input.start }
  events { ADD(n: number) RESET }
  internalEvents { APPLY(n: number) }
  emitted { Changed(n: number) }
  output: number
  actions { log(label: string, n: number) }
  guards { online valid(n: number) { n > 0 } }
  delays { reminder deadline }
  facts(event: ADD) { next = ctx.total + event.n }
  ruleset choose(event: ADD) -> Option<number> {
    | facts.next <= 10 => Option.Some(facts.next)
    _ => Option.None
  }
  initial Waiting
  state Waiting {
    entry log("entry", ctx.total)
    exit log("exit", ctx.total)
    on ADD [not guard valid(event.n) or not guard online] / log("blocked", ctx.total)
    on ADD -> match choose(event) {
      Option.Some(n) if n == facts.next => Pending(n) / raise APPLY(n)
      _ => Done
    }
  }
  state Pending(n: number) {
    on APPLY -> Check assign { total = event.n } / log("patch", input.n), emit Changed(event.n)
  }
  choice Check {
    match ctx.total {
      10 => Done
      _ => Counting
    }
  }
  state Counting {
    entry log("enter", ctx.total)
    exit log("leave", ctx.total)
    after reminder / log("reminder", ctx.total)
    timeout deadline -> Done assign { total = ctx.total + 1 }
    on RESET -> Waiting assign { total = 0 }
  }
  final Done output ctx.total
}`
const add = (n: number) => ({ type: "ADD", n })
function bindMeter(log: Log) {
  return {
    guards: {
      online: (scope: LiveMachineScope) => {
        log.push(["online", scope.context.total, scope.event.type])
        return true
      },
    },
    actions: {
      log: (label: string, n: number, scope: LiveMachineScope) =>
        log.push([label, n, scope.context.total, scope.event.type]),
    },
    delays: {
      reminder: ({ context }: LiveMachineScope) => Number(context.total),
      deadline: () => 20,
    },
  }
}

test("AOT and Live agree on guard order, match, inputs, raise, patch timing, choice, hooks, emit and timers", async () => {
  const trace = await trajectory(
    flow,
    [add(0), add(3), 4, 1, { type: "RESET" }, 20, add(2), 2, 17, 1],
    bindMeter,
    { start: 2 },
  )
  expect(trace[1]?.log).toEqual([["blocked", 2, 2, "ADD"]])
  expect(trace[2]).toMatchObject({
    state: "Counting",
    context: { total: 5 },
    log: [
      ["online", 2, "ADD"],
      ["exit", 2, 2, "ADD"],
      ["patch", 5, 2, "APPLY"],
      ["emit", { type: "Changed", n: 5 }],
      ["enter", 5, 5, "APPLY"],
    ],
  })
  expect(trace[3]?.log).toEqual([])
  expect(trace[4]?.log).toEqual([["reminder", 5, 5, "xstate.after.reminder.Meter.Counting"]])
  expect(trace[6]).toMatchObject({ state: "Waiting", context: { total: 0 } })
  expect(trace[9]?.state).toBe("Counting")
  expect(trace[10]).toMatchObject({ status: "done", output: 3 })
  const immediate = await trajectory(flow, [add(8)], bindMeter, { start: 2 })
  expect(immediate.at(-1)).toMatchObject({ status: "done", output: 10 })
  const miss = await trajectory(flow, [add(9)], bindMeter, { start: 2 })
  expect(miss.at(-1)).toMatchObject({ status: "done", output: 2 })
})

test("parallel regions, hierarchical completion, parameterized choice and history use XState semantics", async () => {
  const payment = await trajectory(
    model("payment-routing"),
    [{ type: "APPROVE" }, { type: "ARCHIVED" }, { type: "CHARGED" }],
    (log) => ({ actions: { notify: () => log.push("notify") } }),
    { amount: 120, ticket: "A" },
  )
  expect(payment[0]?.inputs).toEqual({ "PaymentRouting.Check.Review": { amount: 120 } })
  expect(payment.at(-1)).toMatchObject({
    status: "done",
    context: { receipt: "A" },
    log: ["notify"],
  })
  const history = await trajectory(
    model("document-editor"),
    ["REVIEW", "RESTART", "PAUSE", "RESUME_STEP", "PAUSE", "RESUME_PAGE"].map((type) => ({ type })),
    (log) => ({
      actions: { review: () => log.push("review"), warn: () => log.push("warn") },
    }),
  )
  expect(history[4]).toMatchObject({ state: { Active: { Draft: "Check" } }, log: ["review"] })
  expect(history[6]).toMatchObject({ state: { Active: { Draft: "Write" } }, log: [] })
})

test("AOT and Live use the same optional event and business rule inputs", async () => {
  for (const [total, final] of [
    [12, "Approved"],
    [13, "Review"],
  ] as const) {
    for (const type of ["APPLY", "RETRY"]) {
      const trace = await trajectory(model("rule-inputs"), [{ type, total }], undefined, {
        policy: { enabled: true, limit: 12 },
      })
      expect(trace.at(-1)?.state).toBe(final)
    }
  }
  for (const command of [100, { type: "BID", amount: 49 }, { type: "REVISE", amount: 51 }]) {
    const trace = await trajectory(model("optional-events"), [command])
    expect(trace.at(-1)?.state).toBe(
      typeof command === "number" || command.amount >= 50 ? "Sold" : "Declined",
    )
  }
})

test.each(["complete", "partial", "rejected", "cancelled"])(
  "invoke %s takes the same branches and cancels late replies",
  async (outcome) => {
    const result = await compare(model("stock-reservation"), async (create) => {
      const log: Log = []
      let signal: AbortSignal | undefined
      let reads = 0
      const actors = {
        get stock() {
          reads++
          return async function (this: unknown, abort: AbortSignal) {
            if (this !== actors) throw new Error("wrong receiver")
            signal = abort
            if (outcome === "rejected") throw new Error("offline")
            return { _adt: "Result", _tag: "Ok", value: outcome === "partial" ? 2 : 3 }
          }
        },
      }
      const machine = await create({
        actors,
        actions: { reserve: (n: number) => log.push(n), reject: (s: string) => log.push(s) },
      })
      const actor = createActor(machine).start()
      try {
        if (outcome === "cancelled") actor.send({ type: "CANCEL" })
        await waitFor(actor, (s) => s.value !== "Checking", { timeout: 1000 })
        if (outcome === "partial") actor.send({ type: "ACCEPT", units: 2 })
        const snapshot = actor.getSnapshot()
        expect(reads).toBe(1)
        return { log, state: snapshot.value, context: snapshot.context, aborted: signal?.aborted }
      } finally {
        actor.stop()
      }
    })
    if (outcome === "cancelled")
      expect(result).toMatchObject({ state: "Cancelled", log: [], aborted: true })
    else if (outcome === "rejected") expect(result).toMatchObject({ state: "Offline", log: [] })
    else expect(result).toMatchObject({ state: "Reserved", log: [outcome === "partial" ? 2 : 3] })
  },
)

test("numeric exceptions and missing hook payloads surface the same actor errors", async () => {
  const divide = await trajectory(
    `machine Divide {
    context { n: number = 0 }
    events { GO }
    initial A state A { on GO assign { n = 1 / ctx.n } }
  }`,
    [{ type: "GO" }],
  )
  expect(divide.at(-1)?.error).toMatch(/Division by zero at line \d+, offset \d+/)
  const hook = await trajectory(
    `machine Missing {
    events { A(n: number) B }
    actions { log(n: number) }
    initial S state S { on A | B -> T }
    state T { entry log(event.n) }
  }`,
    [{ type: "B" }],
    (log) => ({ actions: { log: () => log.push("bad") } }),
  )
  expect(hook.at(-1)?.error).toContain("Missing required value: Missing.log event.n")
})

test("missing invoke input fails before starting a host actor", async () => {
  const trace = await trajectory(
    `machine Lookup {
    events { FIND(key: string) RETRY }
    actors { read(key: string): string }
    initial Idle state Idle { on FIND | RETRY -> Loading }
    state Loading { invoke read(event.key) { onDone -> Done } }
    final Done
  }`,
    [{ type: "RETRY" }],
    (log) => ({
      actors: {
        read: async (key: string) => {
          log.push(key)
          return key
        },
      },
    }),
  )
  expect(trace.at(-1)?.error).toContain("Missing required value: Lookup.read event.key")
})

test("non-finite output from a host invocation fails at the final state", async () => {
  const source = `machine ResultCheck {
    context { value: number = 0 }
    actors { read: number }
    output: number
    initial Loading
    state Loading { invoke read { onDone -> Done assign { value = event.output } } }
    final Done output ctx.value
  }`
  const result = await compare(source, async (create) => {
    const logic = await create({ actors: { read: async () => Infinity } })
    const actor = createActor(logic)
    try {
      return await new Promise<string>((resolve) => {
        actor.subscribe({
          complete: () => resolve("unexpected success"),
          error: (error) => resolve(String(error)),
        })
        actor.start()
      })
    } finally {
      actor.stop()
    }
  })
  expect(result).toMatch(/Expected a finite number at line 7, offset \d+/)
})

test("object references from startup input retain their identity in guards", async () => {
  const policy = { rate: 5 }
  const trace = await trajectory(
    `type Policy = { rate: number }
  machine Identity {
    input { policy: Policy }
    context { policy: Policy = input.policy }
    events { CHECK(policy: Policy) }
    ruleset same(event: CHECK) -> boolean { event.policy == ctx.policy => true | _ => false }
    initial Start state Start {
      on CHECK [ruleset same(event)] -> Same
      on CHECK -> Other
    }
    final Same final Other
  }`,
    [{ type: "CHECK", policy }],
    undefined,
    { policy },
  )
  expect(trace.at(-1)?.state).toBe("Same")
})

test("guard overrides keep the original receiver, bind once and short-circuit like AOT", async () => {
  const desk = model("guard-defaults")
  const request = { type: "REQUEST", amount: 5 }
  const trace = await trajectory(desk, [{ type: "SET_LIMIT", amount: 20 }, request], (log) => {
    const host = {
      get fast() {
        log.push("bind")
        return function (this: unknown, n: number, { context, event }: LiveMachineScope) {
          log.push([this === host, n, context.limit, event.type])
          return false
        }
      },
    }
    return { guards: host }
  })
  expect(trace[0]?.log).toEqual(["bind"])
  expect(trace.at(-1)).toMatchObject({ state: "Review", log: [[true, 5, 20, "REQUEST"]] })
  const paused = await trajectory(desk, [{ type: "PAUSE" }, request], () => ({
    guards: {
      fast: () => {
        throw new Error("unreachable")
      },
    },
  }))
  expect(paused.at(-1)?.state).toBe("Review")
  const thrown = await trajectory(desk, [request], () => ({
    guards: {
      fast: () => {
        throw new Error("no fallback on exception")
      },
    },
  }))
  expect(thrown.at(-1)?.error).toContain("no fallback on exception")
})

test("actions and both named timers keep their original instance and bind once", async () => {
  const source = `machine Receivers {
    actions { note(n: number) }
    delays { soft hard }
    guards { ready }
    initial Start
    state Start {
      entry note(1)
      after soft [guard ready] / note(2)
      timeout hard -> Done
    }
    final Done
  }`
  const trace = await trajectory(source, [2, 1], (log) => {
    class Actions {
      #sum = 0
      note(n: number) {
        this.#sum += n
        log.push(this.#sum)
      }
    }
    class Delays {
      #deadline = 3
      get soft() {
        log.push("bind")
        return function (this: unknown) {
          return this === delays ? 2 : 20
        }
      }
      hard() {
        return this.#deadline
      }
    }
    const actions: { note(n: number): void } = new Actions()
    const delays: { soft(): number; hard(): number } = new Delays()
    const guards = {
      get ready() {
        log.push("guard")
        return function (this: unknown) {
          return this === guards
        }
      },
    }
    return { actions, delays, guards }
  })
  expect(trace).toMatchObject([
    { state: "Start", log: ["guard", "bind", 1] },
    { state: "Start", log: [3] },
    { state: "Done", log: [] },
  ])
})

test("control expressions see own protocol fields and never inherited values", async () => {
  const trace = await trajectory(
    `machine OwnFields {
    internalEvents { STEP(__proto__: string, constructor: string) }
    emitted { Seen(__proto__: string | undefined, constructor: string | undefined) }
    initial Start
    state Start {
      entry emit Seen(event.__proto__, event.constructor), raise STEP("first", "second")
      on STEP / emit Seen(event.__proto__, event.constructor)
    }
  }`,
    [],
  )
  expect(trace[0]?.log).toEqual([
    ["emit", { type: "Seen", ["__proto__"]: undefined, constructor: undefined }],
    ["emit", { type: "Seen", ["__proto__"]: "first", constructor: "second" }],
  ])
})

test("a live rule budget preserves the AOT decision or fails before taking the edge", async () => {
  const source = `machine Bounded {
    events { GO(n: number) SKIP }
    ruleset allowed(event: GO) -> boolean { event.n > 0 and event.n < 10 => true | _ => false }
    initial Ready
    state Ready { on GO [ruleset allowed(event)] -> Done on SKIP -> Done }
    final Done
  }`
  const event = { type: "GO", n: 1 }
  const loaded = await loadLiveMachine(source)
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const input = { context: {}, event }
  const { steps } = loaded.rules.evaluateRuleset("allowed", input)
  expect(steps).toBeGreaterThan(1)
  const trace = await trajectory(source, [event], () => ({ maxSteps: steps }))
  expect(trace.at(-1)).toMatchObject({ status: "done", state: "Done" })
  // Only the interpreter charges AST steps. AOT has no such budget.
  const maxSteps = steps - 1
  const limited = await loadLiveMachine(source, { maxSteps })
  assert(limited.ok)
  expect(() => limited.rules.evaluateRuleset("allowed", input)).toThrow(RuleStepLimitError)
  const short = { context: {}, event: { type: "GO", n: 0 } }
  expect(limited.rules.evaluateRuleset("allowed", short).value).toBe(false)
  const actor = createActor(limited.machine)
  const errors: unknown[] = []
  actor.subscribe({ error: (error) => errors.push(error) })
  try {
    actor.start()
    actor.send(event)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(RuleStepLimitError)
    expect(errors[0]).toMatchObject({ maxSteps })
    expect(actor.getSnapshot()).toMatchObject({ status: "error", error: errors[0] })
    actor.send({ type: "SKIP" })
    expect(actor.getSnapshot()).toMatchObject({ status: "error", error: errors[0] })
  } finally {
    actor.stop()
  }
})
