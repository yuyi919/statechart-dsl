import { readFileSync } from "node:fs"
import { loadLiveRules } from "@stateclause/compiler/browser"
import { expect, test } from "vite-plus/test"
import { createActor } from "xstate"
import { implementFogHarbor, rulesFogHarbor as rules } from "../src/generated/fog-harbor.machine"

const tune = { type: "TUNE", frequency: "1742" } as const

function investigate() {
  const actor = createActor(implementFogHarbor({}))
  actor.start()
  type Action = Exclude<Parameters<typeof actor.send>[0]["type"], "TUNE">
  function visit(...actions: Action[]) {
    for (const type of actions) actor.send({ type })
    return actor.getSnapshot()
  }
  function evidence() {
    const input = { context: actor.getSnapshot().context, event: { type: "INSPECT" as const } }
    return {
      count: rules.evalRule_progress(input),
      open: rules.evalRule_towerOpen(input),
      signal: rules.evalRule_canSignal(input),
      objective: rules.evalRule_objective(input),
    }
  }
  return { actor, visit, evidence }
}

test("the objective follows evidence even when the player takes a detour", () => {
  const { actor, visit, evidence } = investigate()
  const goal = () => evidence().objective.title
  expect(evidence().objective).toMatchObject({ _tag: "Objective", title: "搜集识别码" })
  visit("BOATHOUSE", "INSPECT", "TOWER", "RADIO")
  expect(goal()).toBe("核对浮标号")
  visit("DOCK", "INSPECT", "RADIO")
  expect(goal()).toBe("接收电报")
  actor.send(tune)
  expect(goal()).toBe("查阅海图")
  visit("BOATHOUSE", "INSPECT", "TOWER")
  expect(goal()).toBe("查阅海图")
  visit("INSPECT")
  expect(goal()).toBe("指引航向")
  expect(visit("WEST").output).toMatchObject({ _tag: "Ending", title: "雾散人归" })
})

test("a guessed frequency cannot replace either clue, and a locked tower leaves you in place", () => {
  const { actor, visit, evidence } = investigate()
  expect(evidence()).toMatchObject({ count: 0, open: false, signal: false })
  for (const place of ["Dock", "Boathouse", "Radio"] as const) {
    actor.send(tune)
    expect(visit("TOWER").value).toBe(place)
    expect(visit("WEST", "EAST").status).toBe("active")
    if (place === "Dock") visit("BOATHOUSE")
    if (place === "Boathouse") visit("INSPECT", "RADIO")
  }
  expect(evidence()).toMatchObject({ count: 1, open: false })
  expect(actor.getSnapshot().context.feedback).toContain("电报")
  actor.stop()
})

test("a failed tuning can be retried, and retuning cannot overwrite the decoded message", () => {
  const { actor, visit, evidence } = investigate()
  visit("INSPECT", "RADIO", "INSPECT")
  actor.send(tune)
  expect(actor.getSnapshot().context.feedback).toContain("船坞")
  visit("BOATHOUSE", "INSPECT", "RADIO")
  const wrong = { ...tune, frequency: "4217" }
  const { context } = actor.getSnapshot()
  expect(rules.evalRule_decode({ context, event: wrong })).toMatchObject({
    _tag: "Err",
    error: { _tag: "StaticNoise" },
  })
  actor.send(wrong)
  expect(actor.getSnapshot().context.feedback).toContain("杂音")
  expect(evidence()).toMatchObject({ count: 2, open: false })
  actor.send(tune)
  const message = actor.getSnapshot().context.message
  expect(message).toMatchObject({ _tag: "Some" })
  actor.send(wrong)
  expect(visit("INSPECT").context.message).toEqual(message)
  expect(evidence()).toMatchObject({ count: 3, open: true, signal: false })
  actor.stop()
})

test.each([
  ["EAST", false, "Grounded"],
  ["WEST", false, "Safe"],
  ["EAST", true, "Grounded"],
  ["WEST", true, "Reunion"],
] as const)("route %s with distress call %s ends in %s", (route, rescue, ending) => {
  const { actor, visit, evidence } = investigate()
  if (rescue) visit("INSPECT", "BOATHOUSE", "INSPECT")
  else visit("BOATHOUSE", "INSPECT", "DOCK", "INSPECT")
  visit("INSPECT", "RADIO")
  actor.send(tune)
  expect(visit("TOWER", "WEST", "EAST").value).toBe("Tower")
  expect(evidence().objective.text).toContain("灯塔")
  visit("INSPECT", "INSPECT")
  expect(evidence()).toMatchObject({ count: 4, signal: true })
  if (rescue) {
    visit("BOATHOUSE", "INSPECT", "INSPECT", "TOWER")
    expect(evidence().count).toBe(5)
  }
  const result = visit(route)
  expect(result).toMatchObject({ value: ending, status: "done" })
  expect(result.output?._tag).toBe("Ending")
  expect(result.output?.text).toContain("白鹭号")
  expect(visit("DOCK", "WEST").value).toBe(ending)
})

test("listening before the chart works, and repeated searches keep the same evidence", () => {
  const { actor, visit, evidence } = investigate()
  visit("BOATHOUSE", "INSPECT", "INSPECT", "DOCK", "INSPECT")
  actor.send(tune)
  expect(evidence()).toMatchObject({ count: 2, open: false })
  visit("RADIO")
  actor.send(tune)
  const { context } = visit("BOATHOUSE", "INSPECT")
  expect(context.distress._tag).toBe("Some")
  expect(visit("INSPECT").context).toEqual(context)
  expect(evidence()).toMatchObject({ count: 4, signal: false })
  expect(visit("DOCK", "TOWER", "INSPECT", "WEST").value).toBe("Reunion")
})

test("live rules and the generated machine agree on every tuning outcome and progress", async () => {
  const source = readFileSync(
    new URL("../../../examples/models/fog-harbor/fog-harbor.sc", import.meta.url),
    "utf8",
  )
  const loaded = await loadLiveRules(source)
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors))
  const { bundle } = loaded
  const { actor, visit } = investigate()
  function compare(frequency: string) {
    const event = { ...tune, frequency }
    const input = { context: actor.getSnapshot().context, event }
    const live = bundle.evaluateAll(input).results
    expect(live.decode).toMatchObject(rules.evalRule_decodeWithTrace(input))
    expect(live.progress).toMatchObject(rules.evalRule_progressWithTrace(input))
    expect(live.objective).toMatchObject(rules.evalRule_objectiveWithTrace(input))
    actor.send(event)
  }
  visit("RADIO")
  compare("1742")
  visit("DOCK", "INSPECT", "RADIO")
  compare("1742")
  visit("BOATHOUSE", "INSPECT", "RADIO")
  compare("4217")
  compare("1742")
  compare("0000")
  actor.stop()
})
