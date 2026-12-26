import {
  rulesTable,
  type GameResult,
  type MaybeSeat,
  type Player,
  type Seat,
  type Speech,
} from "../dist/model/src/index.js"
import { Board, type Entry } from "./board.js"

type Day = {
  day: number
  dawn: Seat[] | null
  speeches: { by: Seat; kind: Speech; text: string }[]
  votes: { by: Seat; target: MaybeSeat }[]
  exile?: MaybeSeat
  extraDeaths: Seat[]
}
export type PublicView = {
  phase: "setup" | "night" | "settling" | "speech" | "voting" | "ended"
  alive: Seat[]
  mic: MaybeSeat
  days: Day[]
  result: GameResult | null
}

type Private = Player & {
  teammates?: Seat[]
  knives?: { day: number; victim: Seat }[]
  inspections?: { day: number; target: Seat; wolf: boolean }[]
  stock?: { antidote: boolean; poison: boolean }
  canShoot?: boolean
}

function identity(seat: Seat, players: Player[]): Private | null {
  const player = players.find((p) => p.seat === seat)
  if (!player) return null
  const self: Private = structuredClone(player)
  if (self.faction === "wolf")
    self.teammates = players
      .filter((p) => p.seat !== seat && p.faction === "wolf")
      .map((p) => p.seat)
  if (self.powers.includes("brew")) self.stock = { antidote: true, poison: true }
  if (self.powers.includes("inspect")) self.inspections = []
  if (self.powers.includes("shoot")) self.canShoot = false
  if (self.stock || self.teammates) self.knives = []
  return self
}

// Never pass through an event, private cause, order of death or global sequence number.
function project(log: readonly Entry[], seat?: Seat) {
  const view: PublicView = { phase: "setup", alive: [], mic: null, days: [], result: null }
  let self: Private | null = null
  let sealed: Day["votes"] = []
  function settle(dead: Set<MaybeSeat>) {
    view.alive = view.alive.filter((s) => !dead.has(s))
    view.phase = "settling"
  }
  for (const { event: e } of log) {
    const day = view.days.at(-1)!
    switch (e.type) {
      case "DealCommitted":
        view.alive = e.players.map((p) => p.seat)
        if (seat !== undefined) self = identity(seat, e.players)
        break
      case "NightStarted":
        view.phase = "night"
        view.days.push({ day: e.day, dawn: null, speeches: [], votes: [], extraDeaths: [] })
        break
      case "NightActionRecorded":
        if (self?.knives && view.alive.includes(self.seat))
          self.knives.push({ day: e.day, victim: e.victim })
        break
      case "SeerInspected":
        if (self?.seat === e.by)
          self.inspections?.push({ day: e.day, target: e.target, wolf: e.wolf })
        break
      case "WitchActed":
        if (self?.stock && self.seat === e.by && e.potion !== "pass")
          self.stock[e.potion === "save" ? "antidote" : "poison"] = false
        break
      case "DawnSettled": {
        const dead = new Set([e.victim, ...e.poisons])
        day.dawn = view.alive.filter((s) => dead.has(s))
        settle(dead)
        break
      }
      case "SpeechStarted":
        view.phase = "speech"
        view.mic = e.seat
        break
      case "SpeechRecorded":
        day.speeches.push({ by: e.by, kind: e.kind, text: e.text })
        view.mic = e.next
        if (e.next === null) view.phase = "voting"
        break
      case "VoteRecorded":
        sealed.push({ by: e.by, target: e.target })
        break
      case "ExileSettled":
        day.votes = sealed
        sealed = []
        day.exile = e.target
        settle(new Set([e.target]))
        break
      case "HunterCalled":
        if (self?.seat === e.by) self.canShoot = true
        break
      case "HunterShotSettled":
        if (self?.seat === e.by) self.canShoot = false
        if (e.target !== null) day.extraDeaths.push(e.target)
        settle(new Set([e.target]))
        break
      case "GameEnded":
        view.phase = "ended"
        view.result = e.result
        break
    }
  }
  return { view, self }
}

export function publicView(log: readonly Entry[]) {
  return project(log).view
}
export function playerView(seat: Seat, log: readonly Entry[]) {
  const { view, self } = project(log, seat)
  return { ...view, self }
}

// REPORT follows each death batch. At these points no microphone, night
// operator or gunner is active, and the winner has not yet been assigned.
export function judgeAuditView(log: readonly Entry[]) {
  const board = new Board()
  const verdicts = []
  for (const { seq, event } of log) {
    board.apply(event)
    if (
      event.type !== "DawnSettled" &&
      event.type !== "ExileSettled" &&
      event.type !== "HunterShotSettled"
    )
      continue
    const census = board.census()
    const trace = rulesTable.evalRule_verdictWithTrace({
      event: { type: "REPORT", census },
      context: {
        day: event.day,
        fromNight: board.fromNight,
        mic: null,
        seer: null,
        witch: null,
        gunner: null,
        winner: "Draw",
      },
    })
    verdicts.push({ seq, census, trace })
  }
  return { entries: structuredClone(log), verdicts }
}
