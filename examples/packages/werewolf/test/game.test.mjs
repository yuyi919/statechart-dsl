import assert from "node:assert/strict"
import { test } from "node:test"
import {
  EventStore,
  NightMove as Move,
  judgeAuditView,
  playerView,
  publicView,
  shuffle,
  withGame,
} from "../dist/run/index.mjs"
import { checkReplay } from "./projections.mjs"

const fixed = { wolfA: 1, wolfB: 2, seer: 3, witch: 4, hunter: 5, villageA: 6, villageB: 7 }
const night = (by, move, day = 1) => ({ type: "NIGHT", day, by, move })
const pass = (by, day = 1) => ({ type: "PASS", day, by })
const speak = (by, text) => ({ type: "SPEAK", day: 1, by, text })
const timeout = (by, day = 1) => ({ type: "TIMEOUT", day, by })
const vote = (by, target, day = 1) => ({ type: "VOTE", day, by, target })
const fire = (target, by = 5) => ({ type: "FIRE", day: 1, by, target })
const reject = (command) => ({ reject: command })
const round = (seats, targets, day = 1) => [
  ...seats.map((s) => pass(s, day)),
  ...seats.map((s, i) => vote(s, targets[i] ?? null, day)),
]

async function play(commands, result, deal = fixed) {
  async function run(game) {
    for (const expected of commands) {
      const cmd = expected.reject ?? expected
      const before = game.at()
      const receipt =
        cmd.type === "TIMEOUT" ? await game.timeout(cmd.day, cmd.by) : await game.submit(cmd)
      assert.equal(receipt, expected.reject ? "Rejected" : "Accepted", JSON.stringify(cmd))
      if (expected.reject) assert.deepEqual(game.at(), before, "rejection cannot append a fact")
      else assert.ok(game.at().length > before.length)
    }
    assert.equal(game.result, result)
    return checkReplay(game, deal)
  }
  const log = await withGame("pure", deal, run)
  assert.deepEqual(await withGame("effect", deal, run), log)
  return log
}

await test("two deaths settle together, then only the hunter can shoot a living seat", async () => {
  const log = await play(
    [
      reject(pass(1)),
      reject(night(2, Move.Kill(5))),
      reject(night(1, Move.Kill(2))),
      reject(night(1, Move.Kill(5), 2)),
      night(1, Move.Kill(5)),
      reject(night(3, Move.Inspect(3))),
      night(3, Move.Inspect(1)),
      reject(night(4, Move.Poison(4))),
      night(4, Move.Poison(1)),
      reject(fire(2, 4)),
      reject(fire(1)),
      reject(fire(5)),
      reject(pass(2)),
      fire(2),
      reject(fire(3)),
    ],
    "VillageWins",
  )
  assert.deepEqual(
    log.map((e) => e.event.type),
    [
      "DealCommitted",
      "NightStarted",
      "NightActionRecorded",
      "SeerInspected",
      "WitchActed",
      "DawnSettled",
      "HunterShotSettled",
      "GameEnded",
    ],
  )
  assert.deepEqual(publicView(log).days[0].dawn, [1, 5])
  const traces = judgeAuditView(log).filter((r) => r.evidence?.ruleset === "verdict")
  assert.deepEqual(
    traces.map((r) => r.evidence.value),
    ["AwaitHunter", "VillageWins"],
  )
  assert.equal(traces[0].evidence.facts.hunterMayShoot, true)
})

await test("a poisoned knife victim dies once, one pass per live seat, tie followed by a new leader", async () => {
  const log = await play([
    night(1, Move.Kill(5)),
    night(3, Move.Inspect(7)),
    night(4, Move.Poison(5)),
    reject(fire(1)),
    reject(speak(5, "dead")),
    reject(speak(2, "interrupt")),
    reject(pass(2)),
    reject(vote(1, 7)),
    reject(speak(1, "")),
    reject(speak(1, null)),
    reject(speak(1, "  \n ")),
    reject(speak(1, "a".repeat(281))),
    reject(timeout(2)),
    reject(timeout(1, 2)),
    speak(1, "  先听 3 号说  "),
    reject(timeout(1)),
    pass(2),
    timeout(3),
    speak(4, "好".repeat(280)),
    pass(6),
    speak(7, "同意"),
    reject(pass(1)),
    reject(vote(1, 1)),
    reject(vote(1, 5)),
    reject(vote(5, 7)),
    vote(1, 7),
    reject(vote(1, 6)),
    vote(2, 6),
    vote(3, 7),
    vote(4, 6),
    vote(6, null),
    reject(vote(6, null)),
    vote(7, 6),
    reject(vote(1, 7)),
  ])
  const first = publicView(log).days[0]
  assert.deepEqual(first.dawn, [5])
  assert.deepEqual(first.speeches, [
    { by: 1, kind: "speak", text: "先听 3 号说" },
    { by: 2, kind: "pass", text: "" },
    { by: 3, kind: "timeout", text: "" },
    { by: 4, kind: "speak", text: "好".repeat(280) },
    { by: 6, kind: "pass", text: "" },
    { by: 7, kind: "speak", text: "同意" },
  ])
  const ballots = judgeAuditView(log).filter(({ event }) => event.type === "VoteRecorded")
  assert.deepEqual(
    ballots.map(({ event: { box }, evidence }) => [
      box.counts.s6,
      box.counts.s7,
      box.peak,
      box.leader,
      box.tied,
      evidence.value,
    ]),
    [
      [0, 1, 1, 7, false, 2],
      [1, 1, 1, 7, true, 3],
      [1, 2, 2, 7, false, 4],
      [2, 2, 2, 7, true, 5],
      [2, 2, 2, 7, true, 6],
      [3, 2, 3, 6, false, 7],
    ],
  )
  assert.equal(first.exile, 6)
  assert.equal(publicView(log).days.length, 2)
})

await test("a tie and a full abstention exile nobody, the last god gets a final decision", async () => {
  const log = await play(
    [
      night(1, Move.Kill(3)),
      night(3, Move.Inspect(1)),
      night(4, Move.Pass),
      ...round([1, 2, 4, 5, 6, 7], [6, 7]),
      night(1, Move.Kill(4), 2),
      reject(night(3, Move.Inspect(2), 2)),
      reject(night(4, Move.Save, 2)),
      night(4, Move.Pass, 2),
      reject(timeout(1, 1)),
      reject(pass(1, 1)),
      ...round([1, 2, 5, 6, 7], [], 2),
      night(1, Move.Kill(5), 3),
      reject({ type: "HOLSTER", by: 5, day: 2 }),
      { type: "HOLSTER", by: 5, day: 3 },
    ],
    "WolvesWin",
  )
  const [tie, blank] = publicView(log).days
  assert.equal(tie.exile, null)
  assert.equal(blank.exile, null)
  assert.deepEqual(
    blank.votes.map((v) => v.target),
    [null, null, null, null, null],
  )
  const verdicts = judgeAuditView(log).filter((e) => e.evidence?.ruleset === "verdict")
  assert.equal(verdicts.at(-2).evidence.facts.powersGone, true)
  assert.equal(verdicts.at(-2).evidence.value, "AwaitHunter")
  assert.equal(verdicts.at(-1).event.target, null)
})

await test("a saved knife, a hunter exiled by day and one-use inventory on the next night", async () => {
  const log = await play(
    [
      night(1, Move.Kill(6)),
      night(3, Move.Inspect(2)),
      night(4, Move.Save),
      ...round([1, 2, 3, 4, 5, 6, 7], [5, 5, 5, 5, null, 5, 5]),
      reject(fire(5)),
      fire(2),
      night(1, Move.Kill(7), 2),
      night(3, Move.Inspect(6), 2),
      reject(night(4, Move.Save, 2)),
      night(4, Move.Poison(1), 2),
    ],
    "VillageWins",
  )
  const [one, two] = publicView(log).days
  assert.deepEqual([one.dawn, one.exile, one.extraDeaths, two.dawn], [[], 5, [2], [1, 7]])
  assert.deepEqual(playerView(4, log).self.stock, { antidote: false, poison: false })
  assert.equal(playerView(2, log).self.knives.length, 1)
})

await test("the last hunter can turn a pending wolf win into a draw", async () => {
  const log = await play(
    [
      night(1, Move.Kill(3)),
      night(3, Move.Inspect(1)),
      night(4, Move.Poison(1)),
      ...round([2, 4, 5, 6, 7], [4, null, 4, 4, 4]),
      night(2, Move.Kill(5), 2),
      reject(fire(2)),
      { type: "FIRE", day: 2, by: 5, target: 2 },
    ],
    "Draw",
  )
  const lastNight = judgeAuditView(log).slice(-3)
  assert.equal(lastNight[0].evidence.facts.edgeGone, true)
  assert.equal(lastNight[0].evidence.value, "AwaitHunter")
  assert.equal(lastNight[1].evidence.value, "Draw")
  assert.equal(lastNight[2].event.result, "Draw")
})

await test("the last wolf and last villager die together, neither side wins first", async () => {
  const log = await play(
    [
      night(1, Move.Kill(6)),
      night(3, Move.Inspect(1)),
      night(4, Move.Pass),
      ...round([1, 2, 3, 4, 5, 7], [null, 1, 1, 1, 1, 1]),
      reject(night(1, Move.Kill(7), 2)),
      night(2, Move.Kill(7), 2),
      night(3, Move.Inspect(2), 2),
      night(4, Move.Poison(2), 2),
    ],
    "Draw",
  )
  const { evidence } = judgeAuditView(log).at(-2)
  assert.equal(evidence.facts.wolvesGone && evidence.facts.villagersGone, true)
  assert.equal(evidence.value, "Draw")
  assert.equal(evidence.matchedArms[0].ruleId, "verdict#6")
})

await test("shuffling the role slots changes neither the mic order nor the smallest living wolf", async () => {
  const deal = { wolfA: 6, wolfB: 2, seer: 7, witch: 3, hunter: 4, villageA: 1, villageB: 5 }
  const log = await play(
    [
      reject(night(6, Move.Kill(1))),
      night(2, Move.Kill(1)),
      night(7, Move.Inspect(2)),
      night(3, Move.Poison(6)),
      ...round([2, 3, 4, 5, 7], []),
      night(2, Move.Kill(5), 2),
      night(7, Move.Inspect(5), 2),
      reject(night(3, Move.Poison(2), 2)),
      night(3, Move.Pass, 2),
    ],
    "WolvesWin",
    deal,
  )
  assert.deepEqual(
    publicView(log).days[0].speeches.map((s) => s.by),
    [2, 3, 4, 5, 7],
  )
})

await test("swapping the knife and poison, the scan and a sealed vote is invisible to bystanders", async () => {
  const route = (knife, poison, scan, choice) =>
    play([
      night(1, Move.Kill(knife)),
      night(3, Move.Inspect(scan)),
      night(4, Move.Poison(poison)),
      ...[1, 2, 4, 5, 7].map((by) => pass(by)),
      vote(1, choice),
    ])
  const a = await route(3, 6, 2, 2)
  const b = await route(6, 3, 7, 7)
  assert.notDeepEqual(a, b)
  assert.equal(a.length, b.length)
  for (let i = 0; i <= a.length; i++) {
    const left = a.slice(0, i)
    const right = b.slice(0, i)
    assert.deepEqual(publicView(left), publicView(right))
    for (const seat of [5, 6, 7]) assert.deepEqual(playerView(seat, left), playerView(seat, right))
  }
})

await test("private cursor, immutable history and atomic rejection of malformed batches", () => {
  const store = new EventStore()
  const event = { type: "NightStarted", day: 1 }
  const rejected = { type: "CommandRejected" }
  assert.equal(store.commit([event]), "Accepted")
  event.day = 8
  store.at()[0].event.day = 9
  assert.equal(store.at()[0].event.day, 1)
  assert.equal(store.commit([rejected]), "Rejected")
  assert.throws(() => store.commit([]), /Missing command receipt/)
  for (const batch of [
    [event, rejected],
    [rejected, event],
    [event, { type: "ProtocolFailed" }],
  ]) {
    assert.throws(() => store.commit(batch), /Invalid command batch/)
  }
  assert.equal(store.head, 1)
  assert.deepEqual(store.at(0), [])
  for (const cursor of [-1, 1.5, 2, NaN, Infinity])
    assert.throws(() => store.at(cursor), RangeError)
  assert.deepEqual(
    Object.values(shuffle(() => 0.5)).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7],
  )
})

for (const target of ["pure", "effect"]) {
  await test(`${target} rejects sparse and missing emissions before appending any prefix`, async () => {
    await withGame(target, fixed, async (game) => {
      const opening = game.at()
      const store = new EventStore()
      assert.equal(store.commit(opening.map(({ event }) => event)), "Accepted")
      const before = checkReplay(store, fixed)
      assert.deepEqual(before, opening)
      assert.equal(await game.submit(night(1, Move.Kill(6))), "Accepted")
      const next = game
        .at()
        .slice(opening.length)
        .map(({ event }) => event)
      assert.ok(next.length)
      const [fact] = next

      // Construct holes without filling them with explicit undefined values.
      const sparse = (length, ...filled) => {
        const batch = []
        batch.length = length
        for (const index of filled) batch[index] = fact
        return batch
      }
      for (const batch of [
        sparse(1),
        sparse(3),
        sparse(3, 1, 2),
        sparse(3, 0, 2),
        sparse(3, 0, 1),
        Object.setPrototypeOf(sparse(1), [{ type: "CommandRejected" }]),
        [undefined],
        [null],
        [fact, undefined, fact],
        [fact, null],
      ]) {
        assert.throws(() => store.commit(batch), /Invalid command batch/)
        assert.equal(store.head, opening.length)
        // checkReplay checks every prefix against the public, seven private and audit views.
        assert.deepEqual(checkReplay(store, fixed), before)
      }
      assert.equal(store.commit(next), "Accepted")
      assert.deepEqual(checkReplay(store, fixed), game.at())
      assert.deepEqual(store.at(opening.length), before)
      before[0].event.deal.wolfA = 7
      assert.deepEqual(store.at(opening.length), opening)
    })
  })
}

await test("the referee owns the clock, serializes competing requests and freezes incoming data", async () => {
  for (const target of ["pure", "effect"]) {
    await assert.rejects(
      withGame(target, { ...fixed, seer: 2 }, async () => {
        assert.fail("duplicate deal reached the table")
      }),
      /Invalid deal/,
    )
    const deal = { ...fixed }
    await withGame(target, deal, async (game) => {
      deal.hunter = 1
      const kill = night(1, Move.Kill(6))
      const pending = [game.submit(kill), game.submit(kill)]
      kill.move.target = 5
      assert.deepEqual(await Promise.all(pending), ["Accepted", "Rejected"])
      await game.submit(night(3, Move.Inspect(2)))
      await game.submit(night(4, Move.Pass))
      assert.deepEqual(publicView(game.at()).alive, [1, 2, 3, 4, 5, 7])
      assert.equal(await game.submit(timeout(1)), "Rejected")
      assert.equal(await game.timeout(1, 1), "Accepted")
      assert.equal(await game.timeout(1, 1), "Rejected")
      checkReplay(game, fixed)
    })
  }
})

if (process.argv.includes("--all-deals")) {
  function* permutations(seats) {
    if (!seats.length) yield []
    for (const seat of seats) {
      for (const rest of permutations(seats.filter((s) => s !== seat))) yield [seat, ...rest]
    }
  }

  await test("hunter resolution and private views across all 7! role-slot assignments", async (t) => {
    let deals = 0
    let prefixes = 0
    for (const [wolfA, wolfB, seer, witch, hunter, villageA, villageB] of permutations(
      Object.values(fixed),
    )) {
      const deal = { wolfA, wolfB, seer, witch, hunter, villageA, villageB }
      const log = await play(
        [
          night(Math.min(wolfA, wolfB), Move.Kill(hunter)),
          night(seer, Move.Inspect(wolfB)),
          night(witch, Move.Poison(wolfA)),
          reject(fire(wolfA, hunter)),
          fire(wolfB, hunter),
        ],
        "VillageWins",
        deal,
      )
      assert.equal(log.length, 8)
      assert.deepEqual(
        publicView(log).alive,
        [seer, witch, villageA, villageB].sort((a, b) => a - b),
      )
      deals++
      prefixes += 2 * (log.length + 1)
    }
    assert.equal(deals, 5040)
    t.diagnostic(`${deals} deals, ${prefixes} prefixes, ${prefixes * 7} player views`)
  })
}
