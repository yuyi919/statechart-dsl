import { expect, test } from "vite-plus/test"
import { atom, createReasonerEngine, pred, v } from "../src/index.ts"

test("TASK-6.4 materialization preserves unique answers across proof paths", () => {
  const x = v("x")
  const engine = createReasonerEngine([
    { id: "hurt", head: pred("hurt", x), body: [pred("insult", x)] },
    { id: "withdraw", head: pred("withdraw", x), body: [pred("hurt", x)] },
  ])
  const alice = atom("alice")
  const bob = atom("bob")
  engine.facts.assert(pred("insult", alice))
  engine.facts.assert(pred("withdraw", bob))

  const answers = () => engine.query(pred("withdraw", x)).solutions.map((s) => s.bindings.get("x"))
  expect(answers()).toEqual(expect.arrayContaining([alice, bob]))
  expect(answers()).toHaveLength(2)
  expect(engine.deriveOnce?.()).toBe(1)
  expect(engine.deriveOnce?.()).toBe(1)
  const after = answers()
  expect(after).toEqual(expect.arrayContaining([alice, bob]))
  expect(after).toHaveLength(2)
})
