import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "vite-plus/test"
import { compileDualFixture } from "./dual-fixture.js"

const stock = readFileSync(
  join(import.meta.dirname, "../../../examples/models/features/stock-reservation.sc"),
  "utf8",
)

const source = `
newtype Id = number
machine Query {
  context { amount: number = 0 }
  output: string
  events { CANCEL CLOSE }
  guards { permit }
  actors { query: Promise<Result<Option<number>, string>> fails unknown }
  actions { mark(previous: number, next: number) entered(value: number, amount: number) reject(reason: string) }
  initial Loading(3)
  state Loading(minimum: number) {
    invoke query {
      onDone [guard permit] -> match event.output {
        | Result.Ok(Option.Some(n)) where n >= input.minimum and
            (event.output is Result.Ok(Option.Some(m)) where (m == n and Id(m) is Id(5)))
          => Report(n) assign { amount = n } / mark(ctx.amount, n)
        | Result.Ok(Option.Some(n)) where n > 0 => Small
        | Result.Ok(_) => Empty
        | Result.Err(why) => Refused / reject(why)
      }
      onDone -> Skipped
      onError -> Offline
    }
    on CANCEL -> Cancelled
  }
  state Report(value: number) {
    initial Ready
    entry entered(input.value, ctx.amount)
    final Ready
    onDone -> Accepted
  }
  state Cancelled { on CLOSE -> Closed }
  final Closed output "closed"
  final Accepted output "accepted"
  final Refused output "refused"
  final Offline output "offline"
  final Small output "small"
  final Empty output "empty"
  final Skipped output "skipped"
}

machine Catalog {
  output: Option<number>
  initial Done
  final Done output Option.Some(7)
}
machine Packet {
  events { GO(packet: { constructor?: unknown, active?: boolean }) NEXT }
  ruleset pick -> boolean { _ => true }
  initial Idle
  state Idle { on GO -> Check(event.packet) }
  state Check(packet: { constructor?: unknown, active?: boolean }) {
    on NEXT -> match pick {
      _ where input.packet.constructor or input.packet.active => Found
      _ => Missing
    }
  }
  final Found
  final Missing
}
machine Flag {
  actors { probe: boolean }
  context { override: boolean = false }
  initial Check
  state Check {
    invoke probe {
      onDone -> match event.output {
        true where event.output == false or ctx.override => Forced
        true where event.output is false => Forced
        _ => Normal
      }
    }
  }
  final Forced
  final Normal
}
machine Parent {
  context { amount: number = 0 }
  output: number
  initial Waiting
  state Waiting {
    invoke lookup: Catalog {
      onDone -> match event.output {
        | Option.None where event.output is Option.Some(n) where Id(n) is Id(3) => Empty
        | Option.Some(n) where n >= 5 => Ready assign { amount = n }
        | _ => Empty
      }
    }
  }
  final Ready output ctx.amount
  final Empty output 0
}`

test("Pure and Effect actors agree on guarded decisions, snapshots, failures and cancellation", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(join(import.meta.dirname, "routing-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture(source + "\n" + stock, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
