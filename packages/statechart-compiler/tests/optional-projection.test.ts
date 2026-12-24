import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "vite-plus/test"
import { compileDualFixture } from "./dual-fixture.js"

const source = `
type Row = { n: number, memo?: string }
newtype Count = number
newtype Flag = boolean
newtype Wrap = unknown
machine Projection {
  events { A(row: Row) B }
  facts {
    row = event.row
    n = facts.row.n
    copy = facts.n
    memo = facts.row.memo
    guarded = event.type == "A" and Count(facts.n) is Count(_)
    some = Option.Some(facts.n)
    wrapped = Wrap(Option.Some(facts.n))
  }
  actions { show(n: number, memo: string | undefined) check(n: Option<number>) }
  ruleset take -> boolean { _ => true }
  ruleset read -> boolean {
    facts.n is number and Count(facts.n) is Count(_) => true
    _ => false
  }
  initial Ready
  state Ready {
    on A -> match take { _ => Entered(facts.copy) / show(facts.n, facts.memo), check(facts.some) }
    on B -> match take { _ => Skipped / show(0, facts.row.memo) }
  }
  state Entered(n: number) { on B -> Done / show(input.n, event.type) }
  final Done
  final Skipped
}

machine ViaChoice {
  context { seen: boolean = false }
  events { GO(ok: boolean) }
  facts { copied = event.ok boxed = Flag(facts.copied) wrapped = Option.Some(facts.copied) }
  ruleset later -> boolean { _ => facts.boxed.value }
  initial Start
  state Start { on GO -> Route }
  choice Route { match later { true => Entered(facts.copied, facts.wrapped) assign { seen = facts.copied } _ => Skipped } }
  state Entered(ok: boolean, wrapped: Option<boolean>) { on GO -> Done }
  final Done final Skipped
}

machine Mixed {
  context { seen: boolean | undefined = true }
  events { GO(ok: boolean) }
  facts { copied = event.ok wrapped = Option.Some(facts.copied) }
  ruleset later -> boolean { event.type == "xstate.after.20.Mixed.Start" => true _ => false }
  initial Start
  state Start { on GO -> Route after 20ms -> Route }
  choice Route { match later { true => Entered(facts.wrapped) assign { seen = facts.copied } _ => Wrong } }
  state Entered(wrapped: Option<boolean | undefined>) { after 1ms -> Done }
  final Done final Wrong
}

machine Completion {
  context { seen: boolean | undefined = false problem: boolean | undefined = false }
  events { GO(output: boolean, error: boolean) LOAD MATCH RAISE PROBE FAIL }
  internalEvents { CHECK(output: boolean, error: boolean) }
  actors { load: string reject: string fails unknown }
  facts { copied = event.output failure = event.error }
  ruleset take -> boolean { _ => true }
  ruleset inspect -> boolean { event.output => true _ => false }
  initial Start
  state Start {
    on GO -> Route
    on RAISE -> Raised / raise CHECK(true, true)
    on LOAD -> Direct
    on MATCH -> Matched
    on PROBE -> Probe
    on FAIL -> Failing
  }
  state Raised { on CHECK -> Route }
  state Direct { invoke load { onDone -> Route } }
  state Matched { invoke load { onDone -> match event.output { "abc" => Route _ => Wrong } } }
  state Probe { invoke load { onDone -> Inspect } }
  state Failing { invoke reject { onDone -> Wrong onError -> Route } }
  choice Route { match take { _ => Done assign { seen = facts.copied, problem = facts.failure } } }
  choice Inspect { match inspect { true => Wrong _ => Done } }
  final Done final Wrong
}

machine CrossRegion {
  context { n: number = 0 }
  events { GO(n: number) BACK(n: number) STOP }
  facts { copied = event.n }
  ruleset take -> boolean { _ => true }
  initial Away
  state Away { on GO -> Both on BACK -> Both.Left.State }
  parallel Both {
    region Left { initial State state State { on GO -> Away } }
    region Right {
      initial Select
      choice Select { match take { _ => Display assign { n = facts.copied } } }
      state Display { on GO -> Away on STOP -> Done }
    }
  }
  final Done
}

machine Resume {
  context { n: number = 0 }
  events { GO(n: number) BACK(n: number) LEAVE STOP }
  facts { copied = event.n }
  ruleset take -> boolean { _ => true }
  initial Away
  state Away { on GO -> Page.Tab on BACK -> Page.last }
  state Page {
    initial Other
    history shallow last -> Other
    on LEAVE -> Away
    state Other { on GO -> Away }
    state Tab {
      initial Select
      choice Select { match take { _ => Display assign { n = facts.copied } } }
      state Display { on GO -> Away on STOP -> Done }
    }
  }
  final Done
}
`

test("match and choice project only the triggering payload without changing public rule types", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(
    join(import.meta.dirname, "optional-projection-consumer.mts.txt"),
    "utf8",
  )
  const dest = await compileDualFixture(source, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
