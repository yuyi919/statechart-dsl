import assert from "node:assert/strict"
import { test } from "node:test"
import { withGame, publicView, playerView, judgeAuditView } from "../dist/run/index.mjs"

const player = (seat, faction, ...powers) => ({ seat, faction, powers, role: `private-${seat}` })
const wolf = (s) => player(s, "wolf")
const god = (s, ...powers) => player(s, "god", ...powers)
const villager = (s) => player(s, "villager")
const seven = [
  wolf(1),
  wolf(2),
  god(3, "inspect"),
  god(4, "brew"),
  god(5, "shoot"),
  villager(6),
  villager(7),
]
const move = (type, by, target, day = 1) => ({ type, day, by, target })
const reject = (command) => ({ reject: command })
const round = (alive, exile, day = 1) => [
  ...alive.map((by) => move("PASS", by, undefined, day)),
  ...alive.map((by) => move("VOTE", by, by === exile ? null : exile, day)),
]

// Independent whitelist for each private view, reconstructed from a log prefix.
function expectedSelf(player, players, events) {
  if (!events.length) return null
  const self = structuredClone(player)
  const { seat, powers, faction } = self
  if (faction === "wolf")
    self.teammates = players
      .filter((p) => p.faction === "wolf" && p.seat !== seat)
      .map((p) => p.seat)
  if (powers.includes("inspect"))
    self.inspections = events
      .filter((e) => e.type === "SeerInspected" && e.by === seat)
      .map(({ day, target, wolf }) => ({ day, target, wolf }))
  if (powers.includes("brew")) {
    const used = events.filter((e) => e.type === "WitchActed" && e.by === seat).map((e) => e.potion)
    self.stock = { antidote: !used.includes("save"), poison: !used.includes("poison") }
  }
  if (powers.includes("shoot"))
    self.canShoot =
      events.findLast((e) => e.type === "HunterCalled" || e.type === "HunterShotSettled")?.type ===
        "HunterCalled" && events.findLast((e) => e.type === "HunterCalled")?.by === seat
  if (faction === "wolf" || powers.includes("brew")) {
    const death = events.findIndex((e) =>
      e.type === "DawnSettled"
        ? e.victim === seat || e.poisons.includes(seat)
        : ["ExileSettled", "HunterShotSettled"].includes(e.type) && e.target === seat,
    )
    self.knives = events
      .slice(0, death < 0 ? events.length : death)
      .filter((e) => e.type === "NightActionRecorded")
      .map(({ day, victim }) => ({ day, victim }))
  }
  return self
}

function verify(game, players) {
  const entries = game.at()
  let previous
  for (let seq = 0; seq <= entries.length; seq++) {
    const log = game.at(seq)
    assert.deepEqual(log, entries.slice(0, seq))
    const events = log.map((e) => e.event),
      last = events.at(-1)
    if (seq) assert.equal(log.at(-1).seq, seq)
    const view = publicView(log)
    assert.deepEqual(Object.keys(view).sort(), ["alive", "days", "mic", "phase", "result"])
    assert.doesNotMatch(
      JSON.stringify(view),
      /private-|victim|role|powers|wolf|seq|poison|gunner|shooter/,
    )
    if (
      [
        "NightActionRecorded",
        "SeerInspected",
        "WitchActed",
        "VoteRecorded",
        "HunterCalled",
      ].includes(last?.type)
    )
      assert.deepEqual(view, previous)
    for (const day of view.days) {
      const votes = events.filter((e) => e.type === "VoteRecorded" && e.day === day.day)
      assert.deepEqual(
        day.votes,
        "exile" in day ? votes.map(({ by, target }) => ({ by, target })) : [],
      )
    }
    assert.deepEqual(playerView(9999, log), { ...view, self: null })
    for (const p of players)
      assert.deepEqual(playerView(p.seat, log), { ...view, self: expectedSelf(p, players, events) })
    const audit = judgeAuditView(log)
    assert.deepEqual(audit.entries, log)
    const reports = events.filter((e) =>
      ["DawnSettled", "ExileSettled", "HunterShotSettled"].includes(e.type),
    )
    assert.equal(audit.verdicts.length, reports.length)
    for (const { seq: site, trace } of audit.verdicts) {
      assert.equal(trace.matchedArms.length, 1)
      assert.match(trace.matchedArms[0].ruleId, /^verdict#[0-5]$/)
      if (site < seq) {
        const receipt = events[site],
          decision = trace.value
        assert.equal(
          receipt.type,
          { Shot: "HunterCalled", End: "GameEnded", Speak: "SpeechStarted", Night: "NightStarted" }[
            decision._tag
          ],
        )
        if (decision._tag === "End") assert.equal(decision.result, receipt.result)
        if (decision._tag === "Shot") assert.equal(decision.by, receipt.by)
        if (decision._tag === "Speak") assert.equal(decision.by, receipt.seat)
      }
    }
    previous = view
  }
  assert.equal(previous.result, game.result ?? null)
  assert.throws(() => game.at(-1), RangeError)
  assert.throws(() => game.at(entries.length + 1), RangeError)
  assert.throws(() => game.at(0.5), RangeError)
  const copy = game.at()
  copy[0].event.players.length = 0
  assert.deepEqual(game.at(), entries)
  return entries
}

async function exercise(players, script, result) {
  async function run(game) {
    for (const item of script) {
      const cmd = item.reject ?? item
      const before = game.at()
      const reply = await game.submit(cmd)
      assert.equal(reply, item.reject ? "Rejected" : "Accepted", JSON.stringify(cmd))
      if (item.reject) assert.deepEqual(game.at(), before)
    }
    assert.equal(game.result, result)
    return verify(game, players)
  }
  const pure = await withGame("pure", players.toReversed(), run)
  assert.deepEqual(await withGame("effect", players, run), pure)
  return pure
}

await test("rejected and forged commands leave no fact, the correct hunter gets the last word", async () => {
  const log = await exercise(
    seven,
    [
      ...["DEAL", "DAWN", "REPORT", "TIMEOUT", "UNKNOWN"].map((type) => reject(move(type, 1, 2))),
      reject(move("KILL", 2, 5)),
      reject(move("KILL", 1, 2)),
      reject(move("KILL", 1, 5, 2)),
      reject(move("KILL", 1, NaN)),
      reject(move("INSPECT", 3, 1)),
      { ...move("KILL", 1, 5), firstSeer: null, firstWitch: null },
      reject(move("INSPECT", 3, 3)),
      { ...move("INSPECT", 3, 1), next: 6, wolf: false },
      reject(move("POISON", 4, 4)),
      move("POISON", 4, 1),
      reject(move("FIRE", 4, 2)),
      reject(move("FIRE", 5, 1)),
      reject(move("HOLSTER", 5, null, 2)),
      move("FIRE", 5, 2),
      reject(move("FIRE", 5, 3)),
    ],
    "VillageWins",
  )
  assert.deepEqual(publicView(log).days[0].dawn, [1, 5])
  assert.equal(playerView(3, log).self.inspections[0].wolf, true)
  assert.deepEqual(
    judgeAuditView(log).verdicts.map((v) => v.trace.matchedArms[0].ruleId),
    ["verdict#0", "verdict#2"],
  )
})

await test("knife and poison overlap, one death and no shot", async () => {
  const log = await exercise(seven, [
    move("KILL", 1, 5),
    move("INSPECT", 3, 1),
    move("POISON", 4, 5),
    reject(move("FIRE", 5, 1)),
    reject(move("SPEAK", 5)),
    reject(move("PASS", 5)),
  ])
  assert.deepEqual(publicView(log).days[0].dawn, [5])
  assert.deepEqual(judgeAuditView(log).verdicts[0].census, {
    fallen: 5,
    hunter: true,
    poisoned: true,
    firstSeat: 1,
    wolves: 2,
    gods: 2,
    villagers: 2,
  })
})

await test("no investigators or witches, two hunters chain on sparse seats before simultaneous extinction", async () => {
  const players = [wolf(2), god(4, "shoot"), god(7, "shoot"), villager(42)]
  const log = await exercise(
    players,
    [move("KILL", 2, 4), move("FIRE", 4, 7), reject(move("FIRE", 4, 2)), move("FIRE", 7, 2)],
    "Draw",
  )
  assert.deepEqual(publicView(log).days[0].extraDeaths, [7, 2])
  await exercise(players, [move("KILL", 2, 42)], "WolvesWin")
})

await test("exile can trigger a holster, then the new night clears the old ballot and accepts another vote", async () => {
  const living = [1, 2, 3, 4, 5, 7]
  const log = await exercise(
    seven,
    [
      move("KILL", 1, 6),
      move("INSPECT", 3, 7),
      move("SKIP", 4),
      ...round(living, 5),
      reject(move("VOTE", 1, 2)),
      move("HOLSTER", 5),
      reject(move("KILL", 1, 6, 2)),
      move("KILL", 1, 7, 2),
      move("INSPECT", 3, 1, 2),
      move("SAVE", 4, null, 2),
      ...round([1, 2, 3, 4, 7], 1, 2),
      reject(move("KILL", 1, 3, 3)),
      move("KILL", 2, 7, 3),
      move("INSPECT", 3, 2, 3),
      reject(move("SAVE", 4, null, 3)),
      move("POISON", 4, 2, 3),
    ],
    "Draw",
  )
  assert.deepEqual(
    publicView(log).days.map((d) => d.dawn),
    [[6], [], [2, 7]],
  )
  assert.deepEqual(
    playerView(1, log).self.knives.map((k) => k.day),
    [1, 2],
  )
})

await test("nine seats, multiple investigators and brewers, combined powers and independent stocks", async () => {
  const players = [
    wolf(1),
    wolf(2),
    god(3, "inspect", "brew"),
    god(4, "inspect"),
    god(5, "brew"),
    god(6, "shoot"),
    villager(7),
    villager(8),
    villager(9),
  ]
  const log = await exercise(
    players,
    [
      move("KILL", 1, 3),
      reject(move("INSPECT", 4, 2)),
      move("INSPECT", 3, 1),
      move("INSPECT", 4, 9),
      reject(move("SAVE", 3)),
      move("POISON", 3, 1),
      move("SAVE", 5),
      ...round([2, 3, 4, 5, 6, 7, 8, 9], null),
      move("KILL", 2, 7, 2),
      move("INSPECT", 3, 4, 2),
      move("INSPECT", 4, 5, 2),
      reject(move("POISON", 3, 2, 2)),
      move("SAVE", 3, null, 2),
      reject(move("SAVE", 5, null, 2)),
      move("POISON", 5, 2, 2),
    ],
    "VillageWins",
  )
  assert.deepEqual(
    publicView(log).days.map((d) => d.dawn),
    [[1], [2]],
  )
  assert.deepEqual(playerView(3, log).self.stock, { antidote: false, poison: false })
})

await test("twelve seats, one saved knife, simultaneous poisons, witch killed overnight still acts", async () => {
  const players = [
    wolf(1),
    wolf(2),
    wolf(3),
    god(4, "brew"),
    god(5, "brew"),
    god(6, "brew"),
    god(7, "shoot"),
    ...[8, 9, 10, 11, 12].map(villager),
  ]
  const log = await exercise(players, [
    move("KILL", 1, 6),
    move("SAVE", 4),
    reject(move("SAVE", 5)),
    move("POISON", 5, 6),
    move("POISON", 6, 7),
    reject(move("FIRE", 7, 2)),
    ...round([1, 2, 3, 4, 5, 8, 9, 10, 11, 12], 1),
  ])
  assert.deepEqual(publicView(log).days[0].dawn, [6, 7])
  assert.equal(publicView(log).days[0].exile, 1)
})

await test("invalid and ambiguous deals fail before an actor is exposed", async () => {
  for (const p of [
    { ...wolf(9), powers: ["fly"] },
    god(9, "shoot", "shoot"),
    god(0),
    { ...wolf(9), faction: "new" },
    villager(7),
    { ...god(9), role: " " },
  ]) {
    await assert.rejects(
      withGame("pure", [...seven, p], () => assert.fail()),
      /Invalid roster/,
    )
  }
  await assert.rejects(
    withGame("effect", [wolf(1), god(2)], () => assert.fail()),
    /Missing faction/,
  )
})
