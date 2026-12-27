import type { EmittedFrom } from "xstate"
import type { implementWerewolfGame } from "../dist/model/src/index.js"

export type Emission = EmittedFrom<ReturnType<typeof implementWerewolfGame>>
export type Fact = Exclude<Emission, { type: "CommandRejected" | "ProtocolFailed" }>
export type Entry = Readonly<{ seq: number; event: Fact }>
export type Receipt = "Accepted" | "Rejected"

// One private log per game. A command is committed only after all invoked children settle.
export class EventStore {
  readonly #entries: Entry[] = []

  get head() {
    return this.#entries.length
  }

  commit(batch: readonly Emission[]): Receipt {
    const { length } = batch
    if (!length) throw new Error("Missing command receipt")
    const entries: Entry[] = []
    // Array.map skips holes. Every slot must hold its own emission before we append.
    for (let index = 0; index < length; index++) {
      const event = Object.hasOwn(batch, index) ? batch[index] : undefined
      if (length === 1 && event?.type === "CommandRejected") return "Rejected"
      if (!event || event.type === "ProtocolFailed" || event.type === "CommandRejected") {
        throw new Error("Invalid command batch")
      }
      entries.push({ seq: this.head + index + 1, event })
    }
    this.#entries.push(...structuredClone(entries))
    return "Accepted"
  }

  at(seq = this.head): Entry[] {
    if (!Number.isInteger(seq) || seq < 0 || seq > this.head)
      throw new RangeError("Invalid sequence")
    return structuredClone(this.#entries.slice(0, seq))
  }
}
