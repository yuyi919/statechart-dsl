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
  facts(event: A | B) {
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
  ruleset read(event: A | B) -> boolean {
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
  facts(event: GO) { copied = event.ok boxed = Flag(facts.copied) wrapped = Option.Some(facts.copied) }
  ruleset later(event: GO) -> boolean { _ => facts.boxed.value }
  initial Start
  state Start { on GO -> Route }
  choice Route { match later(event) { true => Entered(facts.copied, facts.wrapped) assign { seen = facts.copied } _ => Skipped } }
  state Entered(ok: boolean, wrapped: Option<boolean>) { on GO -> Done }
  final Done final Skipped
}

machine Mixed {
  context { seen: boolean | undefined = true empty: boolean | undefined }
  events { GO(ok: boolean) }
  facts(event: GO) { copied = event.ok wrapped = Option.Some(facts.copied) }
  ruleset later -> boolean { _ => true }
  initial Start
  state Start { on GO -> Route after 20ms -> Expired }
  choice Expired { match later { true => Entered(Option.Some(ctx.empty)) assign { seen = ctx.empty } _ => Wrong } }
  choice Route { match later { true => Entered(facts.wrapped) assign { seen = facts.copied } _ => Wrong } }
  state Entered(wrapped: Option<boolean | undefined>) { after 1ms -> Done }
  final Done final Wrong
}

machine Completion {
  context { seen: boolean | undefined problem: boolean | undefined }
  events { GO(output: boolean, error: boolean) LOAD MATCH RAISE PROBE FAIL }
  internalEvents { CHECK(output: boolean, error: boolean) }
  actors { load: string reject: string fails unknown }
  facts(event: GO | CHECK) { copied = event.output failure = event.error }
  ruleset take -> boolean { _ => true }
  ruleset inspect -> boolean { _ => false }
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
  state Direct { invoke load { onDone -> Settled } }
  state Matched { invoke load { onDone -> match event.output { "abc" => Settled _ => Wrong } } }
  state Probe { invoke load { onDone -> Inspect } }
  state Failing { invoke reject { onDone -> Wrong onError -> Settled } }
  choice Route { match take { _ => Done assign { seen = facts.copied, problem = facts.failure } } }
  choice Settled { match take { _ => Done } }
  choice Inspect { match inspect { true => Wrong _ => Done assign { seen = false, problem = false } } }
  final Done final Wrong
}

machine SharedView {
  events { A(n:number) B(n:number) }
  actions { save(snapshot:unknown) }
  facts { common = true }
  facts(event: A | B) { shared = event.n }
  facts(event: A) { onlyA = 1 / event.n }
  ruleset accept(event: A | B) -> boolean { _ => facts.common }
  initial Open
  state Open { on A | B -> match accept(event) { _ => Done / save(facts) } }
  final Done
}

machine CrossRegion {
  context { n: number = 0 }
  events { GO(n: number) BACK(n: number) STOP }
  facts(event: GO | BACK) { copied = event.n }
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
  facts(event: GO | BACK) { copied = event.n }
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

test("match and choice project only the triggering payload while eventless traces exclude event facts", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(
    join(import.meta.dirname, "optional-projection-consumer.mts.txt"),
    "utf8",
  )
  const dest = await compileDualFixture(source, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
