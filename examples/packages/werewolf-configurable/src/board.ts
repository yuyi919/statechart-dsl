import type { EmittedFrom, SendableEventFromLogic } from "xstate"
import type {
  implementTable,
  Census,
  MaybeSeat,
  Player,
  Power,
  Seat,
  Tally,
} from "../dist/model/src/index.js"

type Logic = ReturnType<typeof implementTable>
export type Event = SendableEventFromLogic<Logic>
export type Emission = EmittedFrom<Logic>
export type Fact = Exclude<
  Emission,
  { type: "CommandRejected" | "DawnRequested" | "CensusRequested" }
>
export type Entry = Readonly<{ seq: number; event: Fact }>
type StripHostFields<E> = E extends { day: number; by: Seat }
  ? Omit<
      E,
      | "firstSeer"
      | "firstWitch"
      | "wolf"
      | "next"
      | "tally"
      | (E extends { type: "SAVE" } ? "target" : never)
    >
  : never
export type Request = StripHostFields<Event>
export type Command = Exclude<Request, { type: "TIMEOUT" }>

export function roster(input: readonly Player[]) {
  const players: Player[] = []
  const seats = new Set<Seat>()
  for (const player of input) {
    const { seat, role, faction, powers } = player
    if (
      !Number.isSafeInteger(seat) ||
      seat <= 0 ||
      seats.has(seat) ||
      typeof role !== "string" ||
      !role.trim() ||
      !["wolf", "god", "villager"].includes(faction) ||
      !Array.isArray(powers) ||
      new Set(powers).size !== powers.length ||
      powers.some((p) => !["inspect", "brew", "shoot"].includes(p))
    )
      throw new RangeError("Invalid roster")
    players.push({ seat, role, faction, powers: [...powers] })
    seats.add(seat)
  }
  if (new Set(players.map((p) => p.faction)).size !== 3) throw new RangeError("Missing faction")
  return players.sort((a, b) => a.seat - b.seat)
}

// Both the live index and the judge's replay fold only accepted facts.
// Map iteration retains the seat order established when dealing.
export class Board {
  readonly living = new Map<Seat, Player>()
  readonly usedAntidote = new Set<Seat>()
  readonly usedPoison = new Set<Seat>()
  readonly poisons = new Set<Seat>()
  readonly voters = new Set<Seat>()
  private peak: { count: number; leader: MaybeSeat; tied: boolean } = {
    count: 0,
    leader: null,
    tied: false,
  }
  readonly counts = new Map<Seat, number>()
  knife: MaybeSeat = null
  saved = false
  fallen: Player | undefined
  poisoned = false
  fromNight = true
  readonly guards = {
    alive: (s: Seat) => this.living.has(s),
    wolf: (s: Seat) => this.living.get(s)?.faction === "wolf",
    packLeader: (s: Seat) => {
      for (const p of this.living.values()) if (p.faction === "wolf") return s === p.seat
      return false
    },
    hasAntidote: (s: Seat) => !this.usedAntidote.has(s),
    hasPoison: (s: Seat) => !this.usedPoison.has(s),
  }

  apply(event: Fact) {
    switch (event.type) {
      case "DealCommitted":
        for (const p of event.players) this.living.set(p.seat, p)
        break
      case "NightStarted":
        this.knife = null
        this.saved = false
        this.poisons.clear()
        this.voters.clear()
        this.peak = { count: 0, leader: null, tied: false }
        this.counts.clear()
        break
      case "NightActionRecorded":
        this.knife = event.victim
        break
      case "WitchActed":
        if (event.potion === "save") {
          this.saved = true
          this.usedAntidote.add(event.by)
        } else if (event.potion === "poison" && event.target !== null) {
          this.poisons.add(event.target)
          this.usedPoison.add(event.by)
        }
        break
      case "VoteRecorded":
        this.voters.add(event.by)
        this.peak = this.withVote(event.target)
        if (event.target !== null)
          this.counts.set(event.target, (this.counts.get(event.target) ?? 0) + 1)
        break
      case "DawnSettled":
        this.fromNight = true
        this.remove(event.victim, event.poisons)
        break
      case "ExileSettled":
        this.fromNight = false
        this.remove(event.target)
        break
      case "HunterShotSettled":
        this.remove(event.target)
        break
    }
  }

  private remove(primary: MaybeSeat, poisons: Seat[] = []) {
    this.fallen = primary === null ? undefined : this.living.get(primary)
    this.poisoned = primary !== null && poisons.includes(primary)
    if (primary !== null) this.living.delete(primary)
    for (const victim of poisons) this.living.delete(victim)
  }

  census(): Census {
    const counts = { wolf: 0, god: 0, villager: 0 }
    for (const p of this.living.values()) counts[p.faction]++
    return {
      fallen: this.fallen?.seat ?? null,
      hunter: this.fallen?.powers.includes("shoot") ?? false,
      poisoned: this.poisoned,
      firstSeat: this.next(),
      wolves: counts.wolf,
      gods: counts.god,
      villagers: counts.villager,
    }
  }

  private next(after = 0, power?: Power): MaybeSeat {
    for (const p of this.living.values())
      if (p.seat > after && (!power || p.powers.includes(power))) return p.seat
    return null
  }

  // The same O(1) fold previews a ballot and commits an accepted vote.
  private withVote(target: MaybeSeat) {
    if (target === null) return this.peak
    const count = (this.counts.get(target) ?? 0) + 1
    if (count > this.peak.count) return { count, leader: target, tied: false }
    if (count === this.peak.count) return { ...this.peak, tied: true }
    return this.peak
  }

  private preview(by: Seat, target: MaybeSeat): Tally {
    const { leader, tied } = this.withVote(target)
    return {
      duplicate: this.voters.has(by),
      targetAlive: target !== null && this.living.has(target),
      remaining: this.living.size - this.voters.size - 1,
      leader,
      tied,
    }
  }

  // Whitelist scalar inputs. Never trust the caller's candidate, tally or clock.
  prepare(command: Request): Event {
    const { type, day, by } = command
    switch (type) {
      case "KILL":
        return {
          type,
          day,
          by,
          target: command.target,
          firstSeer: this.next(0, "inspect"),
          firstWitch: this.next(0, "brew"),
        }
      case "INSPECT":
        return {
          type,
          day,
          by,
          target: command.target,
          wolf: this.guards.wolf(command.target),
          next: this.next(by, "inspect"),
        }
      case "SAVE":
        return {
          type,
          day,
          by,
          target: this.saved ? null : this.knife,
          next: this.next(by, "brew"),
        }
      case "POISON":
        return { type, day, by, target: command.target, next: this.next(by, "brew") }
      case "SKIP":
        return { type, day, by, next: this.next(by, "brew") }
      case "FIRE":
        return { type, day, by, target: command.target }
      case "HOLSTER":
        return { type, day, by }
      case "SPEAK":
        return {
          type,
          day,
          by,
          next: this.next(by),
          text: typeof command.text === "string" ? command.text.trim() : "",
        }
      case "PASS":
      case "TIMEOUT":
        return { type, day, by, next: this.next(by) }
      case "VOTE":
        return { type, day, by, target: command.target, tally: this.preview(by, command.target) }
    }
  }
}
