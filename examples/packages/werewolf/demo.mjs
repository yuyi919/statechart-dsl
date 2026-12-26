// Local judge console. Never send the log, audit mode, or its cursor to a player.
import assert from "node:assert/strict"
import { parseArgs } from "node:util"
import {
  NightMove as Move,
  judgeAuditView,
  playerView,
  publicView,
  withGame,
} from "./dist/run/index.mjs"

const { values } = parseArgs({
  options: { seq: { type: "string" }, seat: { type: "string" }, judge: { type: "boolean" } },
})
if (values.seat !== undefined && (values.judge || !/^[1-7]$/.test(values.seat))) {
  throw new Error("Choose a seat from 1 to 7 or --judge")
}
const deal = { wolfA: 1, wolfB: 2, seer: 3, witch: 4, hunter: 5, villageA: 6, villageB: 7 }

async function play(game) {
  const send = async (command) => assert.equal(await game.submit(command), "Accepted")
  const night = (day, by, move) => send({ type: "NIGHT", day, by, move })
  await night(1, 1, Move.Kill(6))
  await night(1, 3, Move.Inspect(1))
  await night(1, 4, Move.Pass)
  await send({ type: "SPEAK", day: 1, by: 1, text: "我想先听听后面的意见。" })
  await send({ type: "PASS", day: 1, by: 2 })
  await send({ type: "SPEAK", day: 1, by: 3, text: "我提议投 1 号。" })
  assert.equal(await game.timeout(1, 4), "Accepted")
  for (const by of [5, 7]) await send({ type: "PASS", day: 1, by })
  for (const by of [1, 2, 3, 4, 5, 7]) {
    await send({ type: "VOTE", day: 1, by, target: by === 1 ? null : 1 })
  }
  await night(2, 2, Move.Kill(7))
  await night(2, 3, Move.Inspect(2))
  await night(2, 4, Move.Poison(2))
  assert.equal(game.result, "Draw")
  return game.at(values.seq === undefined ? undefined : Number(values.seq))
}

const log = await withGame("pure", deal, play)
assert.deepEqual(await withGame("effect", deal, play), log)
const view = values.judge
  ? judgeAuditView(log)
  : values.seat
    ? playerView(Number(values.seat), log)
    : publicView(log)
console.log(JSON.stringify(view, null, 2))
