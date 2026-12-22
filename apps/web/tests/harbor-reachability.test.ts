import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { createActor } from "xstate"
import { implementFogHarbor, rulesFogHarbor as rules } from "../src/generated/fog-harbor.machine"

const machine = implementFogHarbor({})
const inputs = [
  { type: "DOCK" },
  { type: "BOATHOUSE" },
  { type: "RADIO" },
  { type: "TOWER" },
  { type: "INSPECT" },
  { type: "EAST" },
  { type: "WEST" },
  { type: "TUNE", frequency: "4217" },
  { type: "TUNE", frequency: "1742" },
] as const
type Input = (typeof inputs)[number]
const clues = ["dockClue", "boatClue", "message", "chart", "distress"] as const

function replay(path: Input[]) {
  const actor = createActor(machine)
  actor.start()
  try {
    for (const event of path) actor.send(event)
    return actor.getSnapshot()
  } finally {
    actor.stop()
  }
}

type Snapshot = ReturnType<typeof replay>
function key({ value, context }: Snapshot) {
  return JSON.stringify([value, context])
}

test("every active harbor snapshot can still lead to a rescue", () => {
  // Keep the shortest reproducer for each stable snapshot, including error feedback.
  const paths = new Map<string, Input[]>([[key(replay([])), []]])
  const parents = new Map<string, Set<string>>()
  const rescue = new Set<string>()
  const endings = new Set<string>()

  for (const [from, path] of paths) {
    const current = replay(path)
    const { value, context } = current
    const input = { context, event: { type: "INSPECT" as const } }
    const count = clues.filter((k) => context[k]._tag === "Some").length
    assert.equal(rules.evalRule_progress(input), count, from)
    assert.equal(rules.evalRule_towerOpen(input), context.message._tag === "Some", from)
    assert.equal(rules.evalRule_canSignal(input), context.chart._tag === "Some", from)

    for (const event of inputs) {
      if (!current.can(event)) continue
      const trace = [...path, event]
      const next = replay(trace)
      const why = JSON.stringify(trace)
      const notes = new Set<string>()
      for (const k of clues) {
        if (context[k]._tag === "Some") assert.deepEqual(next.context[k], context[k], why)
        const note = next.context[k]
        if (note._tag === "Some") notes.add(note.value)
      }
      assert.equal(notes.size, clues.filter((k) => next.context[k]._tag === "Some").length, why)
      assert.ok(notes.size <= count + 1, why)
      if (context.message._tag === "None" && next.context.message._tag === "Some") {
        assert.equal(value, "Radio", why)
        assert.deepEqual(event, { type: "TUNE", frequency: "1742" }, why)
        assert.equal(context.dockClue._tag, "Some", why)
        assert.equal(context.boatClue._tag, "Some", why)
      }
      if (next.value === "Tower") assert.equal(context.message._tag, "Some", why)
      if (next.status === "done") {
        assert.ok(event.type === "EAST" || event.type === "WEST", why)
        assert.equal(value, "Tower", why)
        assert.equal(context.chart._tag, "Some", why)
        endings.add(next.value)
        if (next.value === "Reunion") rescue.add(from)
        continue
      }

      assert.equal(next.status, "active", why)
      const to = key(next)
      if (!paths.has(to)) paths.set(to, trace)
      if (!parents.has(to)) parents.set(to, new Set())
      parents.get(to)?.add(from)
    }
  }

  assert.deepEqual(endings, new Set(["Grounded", "Safe", "Reunion"]))
  // Walk backwards from rescue signals, including cycles and retries.
  for (const to of rescue) {
    for (const from of parents.get(to) ?? []) rescue.add(from)
  }
  for (const [from, path] of paths) assert.ok(rescue.has(from), JSON.stringify(path))
})
