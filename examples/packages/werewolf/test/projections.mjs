import assert from "node:assert/strict"
import { judgeAuditView, playerView, publicView } from "../dist/run/index.mjs"

const seats = [1, 2, 3, 4, 5, 6, 7]
const ofType = (events, type) => events.filter((e) => e.type === type)
const last = (events, type) => events.findLast((e) => e.type === type)

// Independent allowlist. Reconstruct public deaths from the announced targets, not Life slots.
function expectedPublic(events) {
  const alive = new Set(events.length ? seats : [])
  const days = ofType(events, "NightStarted").map(({ day }) => {
    const today = events.filter((e) => e.day === day)
    const dawn = last(today, "DawnSettled")
    const dead = dawn ? seats.filter((s) => s === dawn.victim || s === dawn.poison) : null
    const speeches = ofType(today, "SpeechRecorded").map(({ by, kind, text }) => ({
      by,
      kind,
      text,
    }))
    const exile = last(today, "ExileSettled")
    const votes = exile
      ? ofType(today, "VoteRecorded").map(({ by, target }) => ({ by, target }))
      : []
    const extraDeaths = ofType(today, "HunterShotSettled").flatMap((e) => e.target ?? [])
    for (const seat of [...(dead ?? []), exile?.target, ...extraDeaths]) alive.delete(seat)
    return { day, dawn: dead, speeches, votes, ...(exile && { exile: exile.target }), extraDeaths }
  })
  const current = days.at(-1)
  const today = events.filter((e) => e.day === current?.day)
  const mic = last(today, "SpeechStarted") ? ([...alive][current.speeches.length] ?? null) : null
  const result = last(events, "GameEnded")?.result ?? null
  const phase = result
    ? "ended"
    : !current
      ? "setup"
      : !current.dawn
        ? "night"
        : !last(today, "SpeechStarted") || "exile" in current
          ? "settling"
          : mic
            ? "speech"
            : "voting"
  return { alive: [...alive], mic, result, days, phase }
}

function expectedSelf(seat, deal, events, days) {
  if (!events.length) return null
  const firstDeath = days.find(
    (d) => d.dawn?.includes(seat) || d.exile === seat || d.extraDeaths.includes(seat),
  )
  const knives = ofType(events, "NightActionRecorded")
    .filter((e) => !firstDeath || e.day <= firstDeath.day)
    .map(({ day, victim }) => ({ day, victim }))
  if (seat === deal.villageA || seat === deal.villageB) return { role: "villager" }
  if (seat === deal.seer) {
    const inspections = ofType(events, "SeerInspected").map(({ day, target }) => ({
      day,
      target,
      wolf: [deal.wolfA, deal.wolfB].includes(target),
    }))
    return { role: "seer", inspections }
  }
  if (seat === deal.witch) {
    const moves = ofType(events, "WitchActed").map((e) => e.move._tag)
    return {
      role: "witch",
      knives,
      stock: { antidote: !moves.includes("Save"), poison: !moves.includes("Poison") },
    }
  }
  if (seat === deal.hunter) {
    const pending = events.at(-1)
    const canShoot =
      (pending.type === "DawnSettled" && pending.victim === seat && pending.poison !== seat) ||
      (pending.type === "ExileSettled" && pending.target === seat)
    return { role: "hunter", canShoot }
  }
  return { role: "wolf", knives, teammate: deal.wolfA + deal.wolfB - seat }
}

export function checkReplay(game, deal) {
  const log = game.at()
  assert.deepEqual(
    log.map((entry) => entry.seq),
    Array.from({ length: log.length }, (_, i) => i + 1),
  )
  assert.deepEqual(log[0].event.deal, deal)
  assert.equal(
    last(
      log.map((r) => r.event),
      "GameEnded",
    )?.result,
    game.result,
  )
  const fullAudit = judgeAuditView(log)
  for (let seq = 0; seq <= log.length; ++seq) {
    // The read side gets the same data a separate process would receive.
    const prefix = JSON.parse(JSON.stringify(game.at(seq)))
    assert.deepEqual(prefix, log.slice(0, seq))
    const events = prefix.map(({ event }) => event)
    const expected = expectedPublic(events)
    assert.deepEqual(publicView(prefix), expected, `public @ ${seq}`)
    for (const seat of seats) {
      const self = expectedSelf(seat, deal, events, expected.days)
      assert.deepEqual(playerView(seat, prefix), { ...expected, self }, `seat ${seat} @ ${seq}`)
    }
    assert.deepEqual(judgeAuditView(prefix), fullAudit.slice(0, seq))
    assert.deepEqual(prefix, log.slice(0, seq), "projections cannot mutate history")
  }
  for (const { event, evidence } of fullAudit) {
    assert.ok(!["CommandRejected", "ProtocolFailed"].includes(event.type))
    if (
      ["DealCommitted", "NightStarted", "GameEnded"].includes(event.type) ||
      (event.type === "ExileSettled" && event.target === null)
    ) {
      assert.equal(evidence, null)
      continue
    }
    assert.ok(evidence.matchedArms.length)
    for (const { ruleId } of evidence.matchedArms)
      assert.ok(ruleId.startsWith(evidence.ruleset + "#"))
    if (evidence.ruleset === "legalMove") assert.ok(evidence.value)
    if (evidence.ruleset === "priority")
      assert.equal(evidence.value, -(event.seat ?? event.next) || 0)
    if (evidence.ruleset === "verdict") assert.notEqual(evidence.value, "Rejected")
  }
  return log
}
