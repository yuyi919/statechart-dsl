import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { createActor, type AnyStateMachine } from "xstate"
import { compileFixture } from "./compile-fixture.js"
import { compileDualFixture } from "./dual-fixture.js"

const source = `
newtype Flag = boolean
machine Stable {
  events { GO(ok: boolean) }
  facts {
    raw = event.type == "GO" and event.ok
    boxed = Flag(facts.raw)
    kind = event.type
    someKind = Option.Some(event.type)
    atExpiry = event.type == "xstate.after.50.Stable.Waiting"
  }
  actions { log(flag: boolean) }
  ruleset ready -> boolean { _ => facts.boxed.value }
  ruleset later -> boolean {
    facts.atExpiry and event.type is "xstate.after.50.Stable.Waiting"
      and facts is { kind: "xstate.after.50.Stable.Waiting" }
      and facts.someKind is Option.Some("xstate.after.50.Stable.Waiting")
      and facts.kind == "xstate.after.50.Stable.Waiting" => true
    _ => false
  }
  initial Waiting
  state Waiting {
    on GO [ruleset ready] -> Ready
    on GO -> match ready { _ => Report / log(facts.raw) }
    after 50ms [ruleset later] -> Elapsed
    after 50ms -> Ready
  }
  final Ready final Report final Elapsed
}

machine Gate {
  context { count: number = 0 }
  events { GO(packet: { n: number, flag: boolean, blocked: number }) }
  internalEvents { CHECK(n: number) }
  guards { deny admit accepts(n: number, minimum: number) crash(n: number) }
  actions { record(label: string, n: number) }
  facts { enabled = event.packet.flag equal = event.n == ctx.count }
  ruleset admit strategy first -> boolean {
    event.type == "CHECK" => facts.equal
    | facts.enabled => true
    _ => false
  }
  initial Waiting(3)
  state Waiting(minimum: number) {
    on GO [guard deny and guard crash(event.packet.blocked) or not (guard accepts(event.packet.n, input.minimum) or guard crash(0))] -> Wrong
    on GO [ruleset admit and (ruleset admit or guard crash(event.packet.blocked))] -> Checking assign { count = event.packet.n }
      / record("fast", ctx.count), raise CHECK(event.packet.n)
    on GO [ruleset admit] -> Wrong
    on GO [!guard deny and (guard deny or guard admit) and guard admit] -> Slow / record("slow", ctx.count)
    on GO [guard deny] -> Wrong
    on GO -> Default / record("default", ctx.count)
  }
  state Checking {
    on CHECK [not !ruleset admit or guard crash(1)] -> Fast / record("checked", ctx.count)
    on CHECK -> Wrong
  }
  final Fast final Slow final Default final Wrong
}

machine Timed {
  events { START(amount: number, stateId: string) }
  context { total: number = 0 }
  guards { user(n: number) deny }
  delays { START }
  facts { sent = event.amount > 0 or event.stateId }
  ruleset user -> boolean { facts.sent => true _ => false }
  ruleset system -> boolean { facts.sent => false | event.type and ctx.total == 4 => true _ => false }
  initial Idle
  state Idle { on START [ruleset user] -> Waiting assign { total = event.amount } }
  state Waiting {
    on START [guard user(event.amount)] -> Wrong
    after START [ruleset user and guard deny] -> Wrong
    after START [guard user(ctx.total) and !guard deny] -> Expiring
  }
  state Expiring { timeout 1ms [ruleset system or guard deny] -> Group }
  state Group {
    initial End
    final End
    onDone [guard deny or (guard deny and ruleset system)] -> Wrong
    onDone [not !ruleset system] -> Finished
    onDone -> Wrong
  }
  final Finished final Wrong
}

machine Dynamic {
  events { GO BAD NEG LAST GROUP LEGACY }
  guards { liar accept }
  context { x: any = "false" }
  ruleset test -> boolean { _ => ctx.x }
  initial Start
  state Start {
    on GO [ruleset test] -> Taken
    on GO -> Skipped
    on BAD [guard liar or guard accept] -> Taken
    on NEG [not guard liar] -> Taken
    on LAST [guard accept and guard liar] -> Taken
    on GROUP [(guard liar)] -> Taken
    on LEGACY [guard liar] -> Taken
  }
  final Taken final Skipped
}

machine Child {
  output: number
  initial Done
  final Done output 7
}
machine Parent {
  events { RETRY(amount: number, output: boolean, error: boolean, actorId: string) }
  guards { matches(n: number) failed(reason: unknown) crash }
  actors { load: Promise<{ n: number }> fails unknown }
  output: string
  ruleset user -> boolean {
    event.amount > 0 or event.output or event.error or event.actorId => true
    _ => false
  }
  ruleset system -> boolean { event.amount > 0 => false _ => true }
  initial Begin
  state Begin {
    invoke start: Child {
      onDone [ruleset user and guard crash] -> Wrong
      onDone [guard matches(event.output) or guard crash] -> match event.output { 7 => Loading _ => Wrong }
      onDone -> Wrong
    }
  }
  state Loading {
    invoke load {
      onDone [ruleset user and guard crash] -> match event.output { { n } => Wrong }
      onDone [ruleset system or guard crash] -> match event.output {
        { n } where n == 9 => Good
        _ => Wrong
      }
      onError [ruleset user and guard crash] -> Wrong
      onError [guard failed(event.error) or guard crash] -> Offline
      onError -> Wrong
    }
  }
  final Good output "good"
  final Offline output "offline"
  final Wrong output "wrong"
}`

test("Pure and Effect actors agree on short-circuiting, repeated guards and rule event boundaries", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(join(import.meta.dirname, "guard-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture(source, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)

test("a standalone rule guard commits a targetless edge and recomputes on the next event", async () => {
  const { implementLatch } = await compileFixture<{
    implementLatch(this: void, impl: { actions: { record(): void } }): AnyStateMachine
  }>(`machine Latch {
    events { TRY(allowed: boolean) }
    actions { record }
    ruleset allowed -> boolean { _ => event.allowed }
    initial Open
    state Open {
      on TRY [ruleset allowed] / record
      on TRY -> Closed
    }
    final Closed
  }`)
  const log: string[] = []
  const actor = createActor(
    implementLatch({
      actions: {
        record() {
          log.push("action")
        },
      },
    }),
  ).start()
  for (const allowed of [true, false]) {
    actor.send({
      type: "TRY",
      get allowed() {
        log.push("read")
        return allowed
      },
    })
    expect(actor.getSnapshot().value).toBe(allowed ? "Open" : "Closed")
  }
  expect(log).toEqual(["read", "action", "read"])
})
