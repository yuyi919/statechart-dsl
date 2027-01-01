import { assert, expect, test } from "vite-plus/test"
import { createActor, SimulatedClock } from "xstate"
import { createLiveMachineStore, loadLiveMachine } from "../../src/browser.js"

const source = `machine Receivers {
  events { ADD(n: number) }
  actions { note(n: number) }
  delays { time }
  initial A
  state A { on ADD / note(event.n) after time -> Done }
  final Done
}`

test("a class with mutable state and an object method bind to their group, not a copy", async () => {
  class Counter {
    total = 0
    note(n: number) {
      this.total += n
    }
  }
  class Actions extends Counter {}
  const actions = new Actions()
  const delays = {
    ms: 4,
    time() {
      return this.ms
    },
  }
  const store = createLiveMachineStore({ actions, delays, maxHistory: 2 })
  const result = await store.apply(source)
  assert(result.ok, JSON.stringify(result.diagnostics))
  const clock = new SimulatedClock()
  delays.ms = 3
  const actor = createActor(result.machine, { clock }).start()
  try {
    actor.send({ type: "ADD", n: 3 })
    expect(actions.total).toBe(3)
    clock.increment(3)
    expect(actor.getSnapshot().value).toBe("Done")
  } finally {
    actor.stop()
  }
})

test("public event validation requires an own tag and converts invalid values to machine errors", async () => {
  const loaded = await loadLiveMachine(source, {
    actions: { note: () => {} },
    delays: { time: () => 1 },
  })
  assert(loaded.ok)
  for (const event of [
    Object.assign(Object.create({ type: "ADD" }), { n: 2 }),
    { type: Object.create(null), n: 2 },
    {
      get type() {
        throw new Error("bad tag")
      },
    },
  ]) {
    expect(() => loaded.bundle.validateEvent(event)).toThrow(
      expect.objectContaining({ code: "invalid-event" }),
    )
  }
})
