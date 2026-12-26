import type {
  Deal,
  GameResult,
  Life,
  MaybeSeat,
  Potions,
  Seat,
  SpeechKind,
} from "../dist/model/src/index.js"
import type { Entry } from "./store.js"

type Day = {
  day: number
  dawn: Seat[] | null
  speeches: { by: Seat; kind: SpeechKind; text: string }[]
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

// Sorting removes the secret role order. Neither the cause nor the order of a double death is public.
function roster(life: Life | Deal) {
  return [life.wolfA, life.wolfB, life.seer, life.witch, life.hunter, life.villageA, life.villageB]
    .filter((s) => s !== null)
    .sort((a, b) => a - b)
}

// Each run owns its accumulators. Never spread a raw event, seq, or box into a public view.
export function publicView(entries: readonly Entry[]): PublicView {
  const view: PublicView = { phase: "setup", alive: [], mic: null, days: [], result: null }
  let sealed: Day["votes"] = []
  for (const { event } of entries) {
    switch (event.type) {
      case "DealCommitted":
        view.alive = roster(event.deal)
        break
      case "NightStarted":
        view.phase = "night"
        view.days.push({ day: event.day, dawn: null, speeches: [], votes: [], extraDeaths: [] })
        break
      case "DawnSettled": {
        const alive = roster(event.survivors)
        view.days.at(-1)!.dawn = view.alive.filter((seat) => !alive.includes(seat))
        view.alive = alive
        view.phase = "settling"
        break
      }
      case "SpeechStarted":
        view.phase = "speech"
        view.mic = event.seat
        break
      case "SpeechRecorded":
        view.days.at(-1)!.speeches.push({ by: event.by, kind: event.kind, text: event.text })
        view.mic = event.next
        if (event.next === null) view.phase = "voting"
        break
      case "VoteRecorded":
        sealed.push({ by: event.by, target: event.target })
        break
      case "ExileSettled": {
        const day = view.days.at(-1)!
        day.votes = sealed
        sealed = []
        day.exile = event.target
        view.alive = roster(event.survivors)
        view.phase = "settling"
        break
      }
      case "HunterShotSettled":
        if (event.target !== null) view.days.at(-1)!.extraDeaths.push(event.target)
        view.alive = roster(event.survivors)
        break
      case "GameEnded":
        view.phase = "ended"
        view.result = event.result
        break
    }
  }
  return view
}

type Knives = { day: number; victim: Seat }[]
type Self =
  | { role: "wolf"; teammate: Seat; knives: Knives }
  | { role: "seer"; inspections: { day: number; target: Seat; wolf: boolean }[] }
  | { role: "witch"; knives: Knives; stock: Pick<Potions, "antidote" | "poison"> }
  | { role: "hunter"; canShoot: boolean }
  | { role: "villager" }

export type PlayerView = PublicView & { self: Self | null }

function inventory({ antidote, poison }: Potions) {
  return { antidote, poison }
}

function identity(seat: Seat, deal: Deal, stock: Potions): Self {
  if (seat === deal.wolfA || seat === deal.wolfB) {
    return { role: "wolf", teammate: seat === deal.wolfA ? deal.wolfB : deal.wolfA, knives: [] }
  }
  if (seat === deal.seer) return { role: "seer", inspections: [] }
  if (seat === deal.witch) return { role: "witch", knives: [], stock: inventory(stock) }
  if (seat === deal.hunter) return { role: "hunter", canShoot: false }
  return { role: "villager" }
}

export function playerView(seat: Seat, entries: readonly Entry[]): PlayerView {
  let self: Self | null = null
  let alive = true
  for (const { event } of entries) {
    switch (event.type) {
      case "DealCommitted":
        self = identity(seat, event.deal, event.stock)
        break
      case "NightActionRecorded":
        if (alive && (self?.role === "wolf" || (self?.role === "witch" && event.witch === seat))) {
          self.knives.push({ day: event.day, victim: event.victim })
        }
        break
      case "SeerInspected":
        if (self?.role === "seer" && event.by === seat) {
          self.inspections.push({ day: event.day, target: event.target, wolf: event.wolf })
        }
        break
      case "WitchActed":
        if (self?.role === "witch" && event.by === seat) self.stock = inventory(event.stock)
        break
      case "DawnSettled":
      case "ExileSettled":
      case "HunterShotSettled":
        alive = roster(event.survivors).includes(seat)
        if (self?.role === "hunter")
          self.canShoot = event.type !== "HunterShotSettled" && event.gunner === seat
        break
    }
  }
  return { ...publicView(entries), self }
}
