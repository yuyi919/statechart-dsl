import { createEffectActor, sendAndAwait } from "@xstate/effect"
import { Effect } from "effect"
import { createActor } from "xstate"
import { implementTable, type GameResult, type Player, type Seat } from "../dist/model/src/index.js"
import { implementTableEffect } from "../dist/model/src/effect.js"
import {
  Board,
  roster,
  type Command,
  type Emission,
  type Entry,
  type Event,
  type Request,
} from "./board.js"

export { publicView, playerView, judgeAuditView, type PublicView } from "./views.js"
export type { Command, Entry, Fact } from "./board.js"
export type { Faction, GameResult, Player, Power, Seat } from "../dist/model/src/index.js"

type Receipt = "Accepted" | "Rejected"
export type Judge = {
  submit(command: Command): Promise<Receipt>
  timeout(day: number, by: Seat): Promise<Receipt>
  at(seq?: number): Entry[]
  readonly result: GameResult | undefined
}

function valid(command: Request) {
  if (!Number.isSafeInteger(command.by) || !Number.isSafeInteger(command.day)) return false
  switch (command.type) {
    case "KILL":
    case "INSPECT":
    case "POISON":
    case "FIRE":
      return Number.isSafeInteger(command.target)
    case "VOTE":
      return command.target === null || Number.isSafeInteger(command.target)
    case "SAVE":
    case "SKIP":
    case "HOLSTER":
    case "SPEAK":
    case "PASS":
    case "TIMEOUT":
      return true
    default:
      return false
  }
}

async function session<T>(
  board: Board,
  players: Player[],
  listen: (handler: (event: Emission) => void) => { unsubscribe(): void },
  dispatch: (event: Event) => Promise<GameResult | undefined>,
  use: (judge: Judge) => Promise<T>,
) {
  const entries: Entry[] = []
  const batch: Emission[] = []
  const subscription = listen((event) => batch.push(event))
  let closed = false
  let result: GameResult | undefined
  let pending = Promise.resolve()

  // Finish all private reports in the same command. No partially published log.
  async function commit(initial: Event): Promise<Receipt> {
    const staged: Entry[] = []
    let input: Event | undefined = initial
    while (input) {
      const output = await dispatch(input)
      input = undefined
      if (!staged.length && batch.length === 1 && batch[0]?.type === "CommandRejected") {
        batch.pop()
        return "Rejected"
      }
      if (!batch.length) throw new Error("Missing receipt")
      for (const event of batch.splice(0)) {
        if (input || event.type === "CommandRejected") throw new Error("Invalid command batch")
        if (event.type === "DawnRequested") {
          input = {
            type: "DAWN",
            victim: board.saved ? null : board.knife,
            poisons: [...board.poisons],
          }
        } else if (event.type === "CensusRequested") {
          input = { type: "REPORT", census: board.census() }
        } else {
          staged.push({ seq: entries.length + staged.length + 1, event })
          board.apply(event)
        }
      }
      if (output !== undefined) result = output
    }
    entries.push(...staged)
    return "Accepted"
  }
  function send(request: Request, clock = false) {
    const command = { ...request }
    // Take one copy before validation, including for untyped JS callers.
    if (command.type === "TIMEOUT" && !clock) return Promise.resolve("Rejected" as const)
    const receipt = pending.then((): Promise<Receipt> | Receipt =>
      closed || result !== undefined || !valid(command)
        ? "Rejected"
        : commit(board.prepare(command)),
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
    await commit({ type: "DEAL", players })
    return await use({
      submit: (command) => send(command),
      timeout: (day, by) => send({ type: "TIMEOUT", day, by }, true),
      at(seq = entries.length) {
        if (!Number.isInteger(seq) || seq < 0 || seq > entries.length)
          throw new RangeError("Invalid sequence")
        return structuredClone(entries.slice(0, seq))
      },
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
  deal: readonly Player[],
  use: (judge: Judge) => Promise<T>,
) {
  const players = roster(deal)
  const board = new Board()
  const { guards } = board
  if (target === "pure") {
    const actor = createActor(implementTable({ guards })).start()
    try {
      return await session(
        board,
        players,
        (f) => actor.on("*", f),
        (event) => {
          actor.send(event)
          return Promise.resolve(actor.getSnapshot().output)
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
            board,
            players,
            (f) => actor.on("*", f),
            async (event) => {
              await Effect.runPromise(sendAndAwait(actor, event))
              return actor.getSnapshot().output
            },
            use,
          ),
        )
      }),
    ),
  )
}
