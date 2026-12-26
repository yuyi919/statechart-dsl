// Run after both private example packages have been built. Compare only
// observable results at command boundaries: the two private protocols differ.
import assert from "node:assert/strict"
import * as fixed from "../examples/packages/werewolf/dist/run/index.mjs"
import * as flexible from "../examples/packages/werewolf-configurable/dist/run/index.mjs"

const deal = { wolfA: 1, wolfB: 2, seer: 3, witch: 4, hunter: 5, villageA: 6, villageB: 7 }
const players = [
  ["wolf", "wolf"],
  ["wolf", "wolf"],
  ["god", "seer", "inspect"],
  ["god", "witch", "brew"],
  ["god", "hunter", "shoot"],
  ["villager", "villager"],
  ["villager", "villager"],
].map(([faction, role, ...powers], i) => ({ seat: i + 1, role, faction, powers }))

function snapshot(api, game) {
  const log = game.at()
  const seats = players.map(({ seat, faction, powers }) => {
    const { self } = api.playerView(seat, log)
    if (api === flexible) return self
    const { teammate, ...personal } = self
    return { ...personal, seat, faction, powers, ...(teammate ? { teammates: [teammate] } : {}) }
  })
  return { public: api.publicView(log), seats, result: game.result }
}

const { NightMove: Move } = fixed
function asFixed(command) {
  const { type, day, by, target } = command
  const move = {
    KILL: Move.Kill(target),
    INSPECT: Move.Inspect(target),
    POISON: Move.Poison(target),
    SKIP: Move.Pass,
    SAVE: Move.Save,
  }[type]
  return move ? { type: "NIGHT", day, by, move } : command
}

let cases = 0,
  steps = 0
async function compare(commands) {
  let expected
  for (const api of [fixed, flexible])
    for (const entry of ["pure", "effect"]) {
      const transcript = await api.withGame(entry, api === fixed ? deal : players, async (game) => {
        const states = [snapshot(api, game)]
        for (const [type, by, arg, day = 1] of commands) {
          const request = {
            type,
            day,
            by,
            ...(type === "SPEAK" ? { text: arg } : arg === undefined ? {} : { target: arg }),
          }
          const receipt =
            type === "TIMEOUT"
              ? await game.timeout(day, by)
              : await game.submit(api === fixed ? asFixed(request) : request)
          states.push({ receipt, ...snapshot(api, game) })
        }
        return states
      })
      expected ??= transcript
      assert.deepEqual(transcript, expected)
    }
  cases++
  steps += commands.length
  return expected
}

const nights = [
  ["KILL", 1, 6],
  ["INSPECT", 3, 1],
  ["SKIP", 4],
  ["PASS", 6],
  ["SPEAK", 1, "hello"],
  ["PASS", 2],
  ["PASS", 3],
  ["TIMEOUT", 4],
  ["PASS", 5],
  ["PASS", 7],
  ["VOTE", 1, 1],
  ["VOTE", 1, null],
  ["VOTE", 1, 3],
  ...[2, 3, 4, 5, 7].map((seat) => ["VOTE", seat, 1]),
  ["KILL", 2, 7, 2],
  ["INSPECT", 3, 2, 2],
  ["POISON", 4, 2, 2],
]
assert.equal((await compare(nights)).at(-1).result, "Draw")
const shot = await compare([
  ["KILL", 1, 5],
  ["INSPECT", 3, 2],
  ["POISON", 4, 1],
  ["FIRE", 5, 1],
  ["FIRE", 5, 2],
])
assert.equal(shot.at(-2).receipt, "Rejected")
assert.equal(shot.at(-1).result, "VillageWins")
const poisoned = await compare([
  ["KILL", 1, 5],
  ["INSPECT", 3, 2],
  ["POISON", 4, 5],
  ["FIRE", 5, 2],
])
assert.equal(poisoned.at(-1).receipt, "Rejected")
assert.deepEqual(poisoned.at(-1).public.days[0].dawn, [5])

if (process.argv.includes("--all-nights")) {
  for (const victim of [3, 4, 5, 6, 7])
    for (const target of [1, 2, 4, 5, 6, 7]) {
      const potions = [["SKIP", 4], ...[1, 2, 3, 5, 6, 7].map((s) => ["POISON", 4, s])]
      if (victim !== 4) potions.push(["SAVE", 4])
      for (const potion of potions) {
        const states = await compare([["KILL", 1, victim], ["INSPECT", 3, target], potion])
        for (const state of states.slice(1)) assert.equal(state.receipt, "Accepted")
      }
    }
  assert.equal(cases, 237)
}
console.log(JSON.stringify({ cases, steps, actorsPerCase: 4 }))
