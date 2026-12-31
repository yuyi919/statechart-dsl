// No Node dependencies here. Replay the same scenarios under a browser CSP.
import { loadLiveMachine, type RuleBundle } from "@stateclause/compiler/browser"
import { createEffectActor, sendAndAwait } from "@xstate/effect"
import { Effect } from "effect"
import { createActor, waitFor, type SendableEventFromLogic, type SnapshotFrom } from "xstate"
import {
  implementPatrolBot,
  rulesPatrolBot,
  Option,
  Refused,
  Result,
  type Point,
  type Reading,
} from "../dist/model/src/index.js"
import { implementPatrolBotEffect } from "../dist/model/src/effect.js"

type Reply = Result<Reading, Refused>
type Sample = number | "missing" | "undefined" | "refused" | "failed" | "cancel-ok" | "cancel-error"
type Route = ReadonlyArray<readonly [Point, Sample]>
type Equal = (actual: unknown, expected: unknown, label: string) => void
type Logic = ReturnType<typeof implementPatrolBot>
type Command = SendableEventFromLogic<Logic>
type Snapshot = Pick<SnapshotFrom<Logic>, "value" | "context" | "status" | "getInputs" | "can">
type Driver = {
  read(): Snapshot
  send(event: Command): Promise<unknown>
  ready(): Promise<unknown>
}

// Explicit tokens survive JSON. JSON.stringify({ value: undefined }) would erase the key.
export const routes = {
  complete: [
    ["A", 0],
    ["A", 0],
    ["B", 5],
  ],
  missing: [
    ["A", 0],
    ["A", 0],
    ["B", "missing"],
  ],
  boundaries: [
    ["A", "undefined"],
    ["B", -1],
    ["A", 101],
  ],
  reverse: [
    ["B", 0],
    ["A", 100],
    ["A", 87],
  ],
  early: [
    ["A", 2],
    ["A", 101],
  ],
  failures: [
    ["A", "refused"],
    ["B", "failed"],
    ["A", 0.5],
  ],
  cancel: [
    ["A", "cancel-ok"],
    ["B", "cancel-error"],
    ["B", 5],
  ],
} as const satisfies Record<string, Route>

function sensor() {
  type Request = { point: Point; signal: AbortSignal; reply: PromiseWithResolvers<Reply> }
  let next = Promise.withResolvers<Request>()
  return {
    started: () => next.promise,
    probe: (point: Point, signal: AbortSignal) => {
      const reply = Promise.withResolvers<Reply>()
      next.resolve({ point, signal, reply })
      next = Promise.withResolvers<Request>()
      return reply.promise
    },
  }
}

function observe(snapshot: Snapshot, event: Command, live: RuleBundle, equal: Equal) {
  const { context, value: state } = snapshot
  const input = { context, event }
  const gate = rulesPatrolBot.evalRule_canProbeWithTrace(input)
  const progress = rulesPatrolBot.evalRule_progressWithTrace(input)
  // Compare the full common trace, excluding interpreter-only locations and step counts.
  for (const trace of [gate, progress]) {
    const { ruleset, strategy, facts, value, matchedArms } = live.evaluateRuleset(
      trace.ruleset,
      input,
    )
    equal(
      trace,
      {
        ruleset,
        strategy,
        facts,
        value,
        matchedArms: matchedArms.map(({ armIndex, ruleId, result, bindings, wildcard }) => ({
          armIndex,
          ruleId,
          result,
          bindings,
          wildcard,
        })),
      },
      trace.ruleset,
    )
  }
  const mask = (["START", "PROBE_A", "PROBE_B", "CANCEL", "RETURN"] as const).filter((type) =>
    snapshot.can({ type }),
  )
  if (state === "Ready") {
    equal(mask.includes("PROBE_A"), gate.value, "A reserve")
    equal(mask.includes("PROBE_B"), gate.value, "B reserve")
  }
  return {
    state,
    energy: context.energy,
    mask,
    outcome: context.last,
    first: {
      A: Option.isSome(context.a) ? context.a.value : null,
      B: Option.isSome(context.b) ? context.b.value : null,
    },
    progress: progress.value,
    matched: progress.matchedArms.map((arm) => arm.ruleId),
  }
}

async function drive(
  bot: Driver,
  hardware: ReturnType<typeof sensor>,
  switches: { online: boolean; locked: boolean },
  route: Route,
  live: RuleBundle,
  equal: Equal,
) {
  const start = { type: "START" } as const
  for (const [online, locked] of [
    [false, false],
    [true, true],
  ] as const) {
    Object.assign(switches, { online, locked })
    equal(observe(bot.read(), start, live, equal).mask, [], "interlock")
    await bot.send(start)
    equal(bot.read().value, "Docked", "blocked start")
  }
  switches.locked = false
  equal(observe(bot.read(), start, live, equal).mask, ["START"], "enabled start")
  await bot.send(start)

  let previous: string[] = []
  let progress = 0
  const step = (event: Command, sample?: Sample) => {
    const next = observe(bot.read(), event, live, equal)
    // Arms are reported in declaration order. Visiting B first inserts A before it.
    const added = next.matched.filter((id) => !previous.includes(id))
    const delta = next.progress - progress
    equal(added.length, delta, "one new arm per newly completed point")
    previous = next.matched
    progress = next.progress
    return { event: event.type, sample: sample ?? null, ...next, added, delta }
  }
  const steps = [step(start)]
  let late: (() => void) | undefined
  for (const [point, sample] of route) {
    const event = { type: point === "A" ? "PROBE_A" : "PROBE_B" } as const
    const energy = bot.read().context.energy
    const started = hardware.started()
    await bot.send(event)
    equal(bot.read().value, "Scanning", "probe started")
    const { signal, reply, point: requested } = await started
    equal(requested, point, "actor input")
    equal(bot.read().getInputs(), { "PatrolBot.Scanning": { point } }, "state input")
    const scanning = observe(bot.read(), event, live, equal)
    equal(scanning.energy, energy - 1, "charged on launch")
    equal(scanning.mask, ["CANCEL"], "only cancel a running probe")
    if (late) {
      // Release the cancelled request only after the next invocation has started.
      late()
      late = undefined
      await new Promise((resolve) => setTimeout(resolve, 0))
      equal(observe(bot.read(), event, live, equal), scanning, "stale reply")
      equal(bot.read().getInputs(), { "PatrolBot.Scanning": { point } }, "active request unchanged")
    }
    if (sample === "cancel-ok" || sample === "cancel-error") {
      await bot.send({ type: "CANCEL" })
      equal(signal.aborted, true, "interrupted probe")
      late =
        sample === "cancel-ok"
          ? () => reply.resolve(Result.Ok({ value: 42 }))
          : () => reply.reject(new Error("late failure"))
    } else if (sample === "failed") reply.reject(new Error("sensor offline"))
    else if (sample === "refused") reply.resolve(Result.Err(Refused()))
    else if (sample === "missing") reply.resolve(Result.Ok({}))
    else reply.resolve(Result.Ok({ value: sample === "undefined" ? undefined : sample }))

    await bot.ready()
    equal(bot.read().getInputs(), {}, "released state input")
    steps.push(step(event, sample))
  }
  equal(late, undefined, "each stale reply was released")
  const reserve = bot.read()
  if (reserve.context.energy === 1) {
    for (const type of ["PROBE_A", "PROBE_B"] as const) {
      await bot.send({ type })
      equal(bot.read().value, "Ready", "last unit reserved")
      equal(bot.read().context, reserve.context, "blocked probes cost nothing")
    }
  }
  const home = { type: "RETURN" } as const
  await bot.send(home)
  equal(bot.read().status, "done", "returned home")
  steps.push(step(home))
  return steps
}

async function run(source: string, route: Route, equal: Equal) {
  const hardware = sensor()
  const switches = { online: false, locked: false }
  const guards = { online: () => switches.online, locked: () => switches.locked }
  const bindings = { guards, actors: { probe: hardware.probe } }
  const loaded = await loadLiveMachine(source, {
    ...bindings,
    contract: {
      machineName: "PatrolBot",
      rulesets: {
        canProbe: { returnType: "boolean", hasWildcard: true },
        progress: { returnType: "number", strategy: "count" },
      },
    },
  })
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.diagnostics))
  equal(loaded.diagnostics, [], "PatrolBot validation")
  const { rules: live, machine: dynamic } = loaded
  async function pure(machine: Logic | typeof dynamic) {
    const bot = createActor(machine).start()
    try {
      return await drive(
        {
          read: () => bot.getSnapshot(),
          send: async (event) => bot.send(event),
          ready: () => waitFor(bot, (s) => s.value === "Ready", { timeout: 3000 }),
        },
        hardware,
        switches,
        route,
        live,
        equal,
      )
    } finally {
      bot.stop()
    }
  }
  const generated = implementPatrolBotEffect({
    guards,
    actors: {
      probe: (point) =>
        Effect.tryPromise({
          try: (signal) => hardware.probe(point, signal),
          catch: (error) => error,
        }),
    },
  })
  function effect(machine: typeof generated | typeof dynamic) {
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const bot = yield* createEffectActor(machine)
          return yield* Effect.promise(() =>
            drive(
              {
                read: () => bot.getSnapshot(),
                send: (event) => Effect.runPromise(sendAndAwait(bot, event)),
                ready: () => waitFor(bot, (s) => s.value === "Ready", { timeout: 3000 }),
              },
              hardware,
              switches,
              route,
              live,
              equal,
            ),
          )
        }),
      ),
    )
  }

  // Each driver starts a fresh actor. The dynamic machine uses the same
  // Promise/AbortSignal binding under both actor hosts.
  const expected = await pure(implementPatrolBot(bindings))
  equal(await effect(generated), expected, "generated Effect")
  equal(await pure(dynamic), expected, "live XState")
  equal(await effect(dynamic), expected, "live XState on the Effect host")
  return expected
}

export async function replay(source: string, equal: Equal) {
  const traces: Record<string, Awaited<ReturnType<typeof drive>>> = {}
  for (const [name, route] of Object.entries(routes)) {
    traces[name] = await run(source, route, equal)
  }
  return traces
}
