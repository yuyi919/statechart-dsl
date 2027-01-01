import { assert, expect, test } from "vite-plus/test"
import { createActor } from "xstate"
import * as browser from "../../src/browser.js"
import * as node from "../../src/index.js"

const source = `machine Gate {
  events { CHECK(amount: number) RESET }
  actions { write }
  ruleset small(event: CHECK) -> boolean { event.amount <= 5 => true _ => false }
  initial Ready
  state Ready {
    on CHECK [ruleset small(event)] -> Accepted / write
    on CHECK -> Manual
  }
  state Accepted { on RESET -> Ready }
  state Manual { on RESET -> Ready }
}`
const candidate = source.replace("on RESET -> Ready", "on RESET -> Ready / write")
const check = { type: "CHECK", amount: 5 }
const reset = { type: "RESET" }
const ready = { allowedTargets: ["Ready"], allowedEffects: [] }
const contract: node.HostContract = {
  scenarios: [
    {
      initial: ready,
      steps: [
        { event: check, allowedTargets: ["Accepted"], allowedEffects: ["write"] },
        { event: reset, ...ready },
      ],
    },
  ],
}

for (const [entry, api] of [
  ["node", node],
  ["browser", browser],
] as const) {
  test(`${entry} keeps structural analysis, offline admission and live evidence distinct`, async () => {
    const observed: browser.LiveRuleTrace[] = []
    let reads = 0
    let writes = 0
    const bindings = {
      contract,
      actions: { write: () => writes++ },
      get onRuleTrace() {
        reads++
        return (trace: node.LiveRuleTrace) => observed.push(trace)
      },
    }
    const store = api.createLiveMachineStore(bindings)
    const installed = await store.apply(source)
    assert(installed.ok, JSON.stringify(installed.diagnostics))
    expect(reads).toBe(1)

    const analysis = await api.analyzeStatechartSource(candidate)
    assert(analysis.ok, JSON.stringify(analysis.diagnostics))
    expect(analysis.schemaVersion).toBe(1)
    expect(analysis.effectsExecuted).toBe(false)
    const edge = analysis.view.machines[0]!.states[1]!.transitions[0]!
    assert(edge.kind === "event")
    expect(edge).toMatchObject({ event: "RESET", target: "Ready", actions: [{ name: "write" }] })
    const action = edge.actions[0]!.source
    expect(candidate.slice(action.start, action.end)).toBe("write")
    expect(Object.isFrozen(edge.actions)).toBe(true)

    const validation = await api.validateStatechartSource(candidate, bindings)
    expect(validation.ok).toBe(false)
    expect(validation.diagnostics).toMatchObject([
      { code: "host-protocol-effect", line: action.line },
    ])
    for (const result of [
      await api.outlineStatechartSource(candidate, bindings),
      await api.loadLiveMachine(candidate, bindings),
      await store.apply(candidate),
    ]) {
      expect(result.ok).toBe(false)
      expect(result.diagnostics).toEqual(validation.diagnostics)
    }
    expect(store.getCurrent()).toBe(installed.bundle)
    expect(reads).toBe(1)
    expect(observed).toEqual([])
    expect(writes).toBe(0)

    const actor = createActor(installed.machine).start()
    actor.send(check)
    actor.send(reset)
    expect(actor.getSnapshot().value).toBe("Ready")
    actor.stop()
    expect(writes).toBe(1)
    expect(observed).toMatchObject([
      { version: 1, outcome: "committed", event: { type: "xstate.init" }, rules: [] },
      {
        version: 1,
        outcome: "committed",
        event: check,
        rules: [{ ruleset: "small", value: true, matchedArms: [{ ruleId: "small#0" }] }],
      },
      { version: 1, outcome: "committed", event: reset, rules: [] },
    ])
    expect(observed.every((trace) => trace.actorRef === actor)).toBe(true)
    expect(await api.analyzeStatechartSource(candidate)).toEqual(analysis)
  })
}
