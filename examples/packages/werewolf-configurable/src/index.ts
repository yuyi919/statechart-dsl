import { createEffectActor, sendAndAwait } from "@xstate/effect"
import { Effect } from "effect"
import { createActor, type EmittedFrom, type SendableEventFromLogic } from "xstate"
import { implementTable, type Seat, type Tally } from "../dist/model/src/index.js"
import { implementTableEffect } from "../dist/model/src/effect.js"

type Logic = ReturnType<typeof implementTable>
type Event = SendableEventFromLogic<Logic>
type Emission = EmittedFrom<Logic>
export type Fact = Exclude<Emission, { type: "CommandRejected" }>
export type Entry = Readonly<{ seq: number; event: Fact }>
export type Command =
  | Omit<Extract<Event, { type: "SPEAK" }>, "next">
  | Omit<Extract<Event, { type: "PASS" }>, "next">
  | Omit<Extract<Event, { type: "VOTE" }>, "tally">
type Request = Command | Omit<Extract<Event, { type: "TIMEOUT" }>, "next">
type Receipt = "Accepted" | "Rejected"
export type Judge = {
  submit(command: Command): Promise<Receipt>
  timeout(day: number, by: Seat): Promise<Receipt>
  at(seq?: number): Entry[]
}

export function publicView(log: readonly Entry[]) {
  const speech: Extract<Fact, { type: "SpeechRecorded" }>[] = []
  const votes: { by: Seat; target: Seat | null }[] = []
  let mic: Seat | null = null
  let exile: Seat | null | undefined
  for (const { event } of log) {
    switch (event.type) {
      case "SpeechStarted":
        mic = event.firstSeat
        break
      case "SpeechRecorded":
        speech.push(event)
        mic = event.next
        break
      case "VoteRecorded":
        votes.push({ by: event.by, target: event.target })
        break
      case "ExileSettled":
        exile = event.target
        break
    }
  }
  return { speech, mic, exile, votes: exile === undefined ? [] : votes }
}

// Include the candidate in the count without mutating the current ballot.
function preview(
  seats: readonly Seat[],
  log: readonly Entry[],
  by: Seat,
  target: Seat | null,
): Tally {
  const voters = new Set<Seat>()
  const counts = new Map<Seat, number>()
  const count = (seat: Seat | null) => {
    if (seat !== null) counts.set(seat, (counts.get(seat) ?? 0) + 1)
  }
  for (const { event } of log) {
    if (event.type !== "VoteRecorded") continue
    voters.add(event.by)
    count(event.target)
  }
  count(target)
  let peak = 0
  let leader: Seat | null = null
  let tied = false
  for (const [seat, n] of counts) {
    if (n > peak) {
      peak = n
      leader = seat
      tied = false
    } else if (n === peak) tied = true
  }
  return {
    duplicate: voters.has(by),
    targetAlive: target !== null && seats.includes(target),
    remaining: seats.length - voters.size - 1,
    leader,
    tied,
  }
}

function prepare(command: Request, seats: readonly Seat[], log: readonly Entry[]): Event {
  const { type, day, by } = command
  if (type === "VOTE") {
    const target = command.target
    return { type, day, by, target, tally: preview(seats, log, by, target) }
  }
  const next = seats.find((s) => s > by) ?? null
  if (type === "SPEAK") {
    return {
      type,
      day,
      by,
      next,
      text: typeof command.text === "string" ? command.text.trim() : "",
    }
  }
  return { type, day, by, next }
}

async function session<T>(
  seats: Seat[],
  listen: (handler: (event: Emission) => void) => { unsubscribe(): void },
  dispatch: (event: Event) => Promise<boolean>,
  use: (judge: Judge) => Promise<T>,
) {
  const entries: Entry[] = []
  const batch: Emission[] = []
  const subscription = listen((event) => batch.push(event))
  let closed = false
  let pending = Promise.resolve()

  async function commit(event: Event): Promise<Receipt> {
    closed = await dispatch(event)
    if (batch.length === 1 && batch[0]?.type === "CommandRejected") {
      batch.pop()
      return "Rejected"
    }
    if (!batch.length) throw new Error("Missing receipt")
    const records = batch.splice(0).map((fact, i) => {
      if (fact.type === "CommandRejected") throw new Error("Mixed receipt")
      return { seq: entries.length + i + 1, event: fact }
    })
    entries.push(...structuredClone(records))
    return "Accepted"
  }
  function send(request: Request) {
    const command = structuredClone(request)
    const receipt = pending.then((): Promise<Receipt> | Receipt =>
      closed ? "Rejected" : commit(prepare(command, seats, entries)),
    )
    pending = receipt.then(
      () => {},
      () => {
        closed = true
      },
    )
    return receipt
  }
  try {
    await commit({ type: "OPEN", seats, firstSeat: seats[0]! })
    return await use({
      submit(command) {
        switch (command.type) {
          case "SPEAK":
          case "PASS":
          case "VOTE":
            return send(command)
          default:
            return Promise.resolve("Rejected")
        }
      },
      timeout: (day, by) => send({ type: "TIMEOUT", day, by }),
      at(seq = entries.length) {
        if (!Number.isInteger(seq) || seq < 0 || seq > entries.length)
          throw new RangeError("Invalid sequence")
        return structuredClone(entries.slice(0, seq))
      },
    })
  } finally {
    await pending
    closed = true
    subscription.unsubscribe()
  }
}

export async function withDay<T>(
  target: "pure" | "effect",
  living: readonly Seat[],
  use: (judge: Judge) => Promise<T>,
) {
  const seats = [...living].sort((a, b) => a - b)
  if (
    !seats.length ||
    seats.some((s) => !Number.isSafeInteger(s) || s <= 0) ||
    new Set(seats).size !== seats.length
  )
    throw new RangeError("Invalid roster")
  const guards = { alive: (seat: Seat) => seats.includes(seat) }
  if (target === "pure") {
    const actor = createActor(implementTable({ guards })).start()
    try {
      return await session(
        seats,
        (f) => actor.on("*", f),
        (event) => {
          actor.send(event)
          return Promise.resolve(actor.getSnapshot().status === "done")
        },
        use,
      )
    } finally {
      actor.stop()
    }
  }
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const actor = yield* createEffectActor(implementTableEffect({ guards }))
        return yield* Effect.promise(() =>
          session(
            seats,
            (f) => actor.on("*", f),
            async (event) => {
              await Effect.runPromise(sendAndAwait(actor, event))
              return actor.getSnapshot().status === "done"
            },
            use,
          ),
        )
      }),
    ),
  )
}
