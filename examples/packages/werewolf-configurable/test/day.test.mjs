import assert from "node:assert/strict"
import { test } from "node:test"
import { withGame, publicView } from "../dist/run/index.mjs"

// Start with a real night. The second seat saves the third, preserving the roster.
async function withDay(entry, seats, play) {
  const [wolf, witch, victim] = seats.toSorted((a, b) => a - b)
  const deal = seats.map((seat) => ({
    seat,
    role: "fixture",
    faction: seat === wolf ? "wolf" : seat === witch ? "god" : "villager",
    powers: seat === witch ? ["brew"] : [],
  }))
  return withGame(entry, deal, async (game) => {
    assert.equal(await game.submit({ type: "KILL", day: 1, by: wolf, target: victim }), "Accepted")
    assert.equal(await game.submit({ type: "SAVE", day: 1, by: witch }), "Accepted")
    return play(game)
  })
}

const seats = (n) => Array.from({ length: n }, (_, i) => i + 1)
const vote = (by, target) => ({ type: "VOTE", by, target, day: 1 })
const pass = (by) => ({ type: "PASS", day: 1, by })

async function exercise(living, targets, exile) {
  async function play(game) {
    async function reject(command) {
      const before = game.at()
      assert.equal(await game.submit(command), "Rejected")
      assert.deepEqual(game.at(), before)
    }
    const [first, second, third] = living
    await reject(pass(second))
    await reject(pass(999))
    await reject({ ...pass(first), day: 2 })
    await reject({ type: "TIMEOUT", day: 1, by: first })
    await reject(vote(first, second))
    for (const text of ["  ", null, "x".repeat(281)])
      await reject({ type: "SPEAK", by: first, day: 1, text })
    assert.equal(await game.timeout(2, first), "Rejected")
    assert.equal(
      await game.submit({ type: "SPEAK", by: first, day: 1, text: " ok ", next: 999 }),
      "Accepted",
    )
    assert.equal(await game.timeout(1, first), "Rejected")
    assert.equal(await game.timeout(1, second), "Accepted")
    for (const by of living.slice(2)) assert.equal(await game.submit(pass(by)), "Accepted")
    const {
      days: [{ speeches: speech }],
      mic,
    } = publicView(game.at())
    assert.deepEqual(
      speech.map((s) => s.by),
      living,
    )
    assert.deepEqual(
      speech.slice(0, 3).map((s) => s.kind),
      ["speak", "timeout", "pass"],
    )
    assert.equal(speech[0].text, "ok")
    assert.equal(mic, null)
    await reject(pass(first))
    await reject(vote(first, first))
    await reject(vote(first, 999))
    await reject(vote(999, first))
    const cmd = { ...vote(first, targets[0] ?? null), tally: { remaining: 0, leader: 999 } }
    const competing = [game.submit(cmd), game.submit(vote(first, third))]
    cmd.target = 999
    assert.deepEqual(await Promise.all(competing), ["Accepted", "Rejected"])
    for (const [i, by] of living.entries())
      if (i > 0) assert.equal(await game.submit(vote(by, targets[i] ?? null)), "Accepted")
    await reject(vote(first, third))
    const log = game.at()
    const result = publicView(log).days[0]
    assert.equal(result.exile, exile)
    assert.deepEqual(
      result.votes,
      living.map((by, i) => ({ by, target: targets[i] ?? null })),
    )
    const sealedAt = log.find((e) => e.event.type === "ExileSettled").seq
    for (let seq = 0; seq < log.length; seq++) {
      if (seq < sealedAt) assert.equal(publicView(game.at(seq)).days[0]?.votes.length ?? 0, 0)
      assert.equal(log[seq].seq, seq + 1)
    }
    return log
  }
  const pure = await withDay("pure", living.toReversed(), play)
  assert.deepEqual(await withDay("effect", living, play), pure)
}
for (const size of [7, 9, 12])
  await test(`one compile, ${size} living seats`, () => exercise(seats(size), [2, 1, 2, 1, 1], 1))
await test("tied and empty ballots have no exile, gaps never get the mic", async () => {
  await exercise([1, 2, 4, 6, 7], [2, 1], null)
  await exercise([2, 3, 4, 7, 9], [], null)
})
await test("invalid seats cannot start", async () => {
  for (const roster of [[], [2, 2], [0], [1.5]])
    await assert.rejects(
      withDay("pure", roster, async () => {}),
      /Invalid roster|Missing faction/,
    )
})
