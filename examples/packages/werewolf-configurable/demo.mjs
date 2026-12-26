// Local judge only. Do not hand a raw log, seat selector or cursor to a player.
import assert from "node:assert/strict"
import { parseArgs } from "node:util"
import { withGame, publicView, playerView, judgeAuditView } from "./dist/run/index.mjs"

const { values } = parseArgs({
  options: {
    size: { type: "string", default: "9" },
    seat: { type: "string" },
    seq: { type: "string" },
    judge: { type: "boolean" },
  },
})
const size = Number(values.size)
if (!Number.isSafeInteger(size) || size < 7)
  throw new RangeError("This demonstration needs at least seven seats")
const seat = Number(values.seat)
if (
  values.seat !== undefined &&
  (values.judge || !Number.isSafeInteger(seat) || seat < 1 || seat > size)
)
  throw new RangeError("Choose one valid seat or --judge")

// This script needs two wolves, three gifted players and at least two villagers.
// Other deals may omit, repeat or combine powers. See test/game.test.mjs.
const players = Array.from({ length: size }, (_, i) => {
  const [faction, role, ...powers] = [
    ["wolf", "狼人"],
    ["wolf", "狼人"],
    ["god", "预言家", "inspect"],
    ["god", "女巫", "brew"],
    ["god", "猎人", "shoot"],
  ][i] ?? ["villager", "平民"]
  return { seat: i + 1, faction, role, powers }
})
async function play(game) {
  const send = async (type, by, target, day = 1) =>
    assert.equal(await game.submit({ type, by, target, day }), "Accepted")
  await send("KILL", 1, 6)
  await send("INSPECT", 3, 1)
  await send("SKIP", 4)
  const { alive } = publicView(game.at())
  for (const by of alive) {
    if (by === 3)
      assert.equal(
        await game.submit({ type: "SPEAK", by, day: 1, text: "我提议投 1 号。" }),
        "Accepted",
      )
    else if (by === 4) assert.equal(await game.timeout(1, by), "Accepted")
    else await send("PASS", by)
  }
  for (const by of alive) await send("VOTE", by, by === 1 ? null : 1)
  await send("KILL", 2, 5, 2)
  await send("INSPECT", 3, 2, 2)
  await send("SKIP", 4, undefined, 2)
  await send("FIRE", 5, 2, 2)
  assert.equal(game.result, "VillageWins")
  return game.at()
}
const log = await withGame("pure", players, play)
assert.deepEqual(await withGame("effect", players, play), log)
const seq = values.seq === undefined ? log.length : Number(values.seq)
if (!Number.isSafeInteger(seq) || seq < 0 || seq > log.length)
  throw new RangeError("Invalid sequence")
const prefix = log.slice(0, seq)
console.log(
  JSON.stringify(
    values.judge ? judgeAuditView(prefix) : seat ? playerView(seat, prefix) : publicView(prefix),
    null,
    2,
  ),
)
