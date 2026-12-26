import { createEffectActor, sendAndAwait } from "@xstate/effect"
import { Effect } from "effect"
import { createActor, waitFor, type SnapshotFrom } from "xstate"
import {
  implementDayPhase,
  implementDeathResolution,
  implementNightPhase,
  implementSpeechPhase,
  implementWerewolfGame,
  type Deal,
  type GameResult,
  type Seat,
  type rulesWerewolfGame,
} from "../dist/model/src/index.js"
import {
  implementDayPhaseEffect,
  implementDeathResolutionEffect,
  implementNightPhaseEffect,
  implementSpeechPhaseEffect,
  implementWerewolfGameEffect,
} from "../dist/model/src/effect.js"
import { EventStore, type Emission, type Entry, type Receipt } from "./store.js"

type Command = Parameters<typeof rulesWerewolfGame.computeFacts>[0]["event"]
export type PlayerCommand = Exclude<Command, { type: "START" | "TIMEOUT" }>
type Snapshot = Pick<
  SnapshotFrom<ReturnType<typeof implementWerewolfGame>>,
  "value" | "status" | "output"
>

// The judge authenticates 'by' and owns the clock. Only projections leave this boundary.
export type Referee = {
  submit(command: PlayerCommand): Promise<Receipt>
  timeout(day: number, by: Seat): Promise<Receipt>
  at(seq?: number): Entry[]
  readonly result: GameResult | undefined
}

export function shuffle(random = Math.random): Deal {
  const seats: [Seat, Seat, Seat, Seat, Seat, Seat, Seat] = [1, 2, 3, 4, 5, 6, 7]
  for (let i = seats.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1))
    const seat = seats[i]!
    seats[i] = seats[j]!
    seats[j] = seat
  }
  const [wolfA, wolfB, seer, witch, hunter, villageA, villageB] = seats
  return { wolfA, wolfB, seer, witch, hunter, villageA, villageB }
}

function settled({ status, value }: Snapshot) {
  return (
    status !== "active" ||
    value === "Waiting" ||
    (typeof value === "object" &&
      ["Night", "Talking", "Voting", "AwaitShot", "Fault"].includes(value.Play))
  )
}

async function connect<T>(
  listen: (receive: (event: Emission) => void) => { unsubscribe(): void },
  dispatch: (event: Command) => Promise<Snapshot>,
  use: (game: Referee) => Promise<T>,
) {
  const store = new EventStore()
  const batch: Emission[] = []
  const subscription = listen((event) => batch.push(event))
  let result: GameResult | undefined
  let closed = false
  let pending = Promise.resolve()
  function send(command: Command): Promise<Receipt> {
    const event = structuredClone(command)
    const next = pending.then(async (): Promise<Receipt> => {
      if (closed || result !== undefined) return "Rejected"
      const snapshot = await dispatch(event)
      const receipt = store.commit(batch.splice(0))
      if (snapshot.status === "done") result = snapshot.output
      return receipt
    })
    pending = next.then(
      () => {},
      () => {
        closed = true
      },
    )
    return next
  }
  try {
    if ((await send({ type: "START" })) !== "Accepted") throw new Error("Invalid deal")
    return await use({
      submit(command) {
        switch (command.type) {
          case "SPEAK":
            return send({
              ...command,
              text: typeof command.text === "string" ? command.text.trim() : "",
            })
          case "NIGHT":
          case "PASS":
          case "VOTE":
          case "FIRE":
          case "HOLSTER":
            return send(command)
          default:
            return Promise.resolve("Rejected")
        }
      },
      timeout: (day, by) => send({ type: "TIMEOUT", day, by }),
      at: (seq) => store.at(seq),
      get result() {
        return result
      },
    })
  } finally {
    closed = true
    await pending
    subscription.unsubscribe()
  }
}

export async function withGame<T>(
  target: "pure" | "effect",
  deal: Deal,
  use: (game: Referee) => Promise<T>,
) {
  const input = { deal: structuredClone(deal) }
  if (target === "pure") {
    const machine = implementWerewolfGame({
      children: {
        night: implementNightPhase({}),
        speech: implementSpeechPhase({}),
        vote: implementDayPhase({}),
        settle: implementDeathResolution({}),
      },
    })
    const actor = createActor(machine, { input }).start()
    try {
      return await connect(
        (receive) => actor.on("*", receive),
        async (event) => {
          actor.send(event)
          return waitFor(actor, settled, { timeout: 3000 })
        },
        use,
      )
    } finally {
      actor.stop()
    }
  }

  const machine = implementWerewolfGameEffect({
    children: {
      night: implementNightPhaseEffect({}),
      speech: implementSpeechPhaseEffect({}),
      vote: implementDayPhaseEffect({}),
      settle: implementDeathResolutionEffect({}),
    },
  })
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const actor = yield* createEffectActor(machine, { input })
        return yield* Effect.promise(() =>
          connect(
            (receive) => actor.on("*", receive),
            async (event) => {
              await Effect.runPromise(sendAndAwait(actor, event))
              return waitFor(actor, settled, { timeout: 3000 })
            },
            use,
          ),
        )
      }),
    ),
  )
}
