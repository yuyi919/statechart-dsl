import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { createActor, toPromise, type AnyStateMachine } from "xstate"
import { compileFixture } from "./compile-fixture.js"
import { compileDualFixture } from "./dual-fixture.js"

const child = `machine Half {
  input { n: number }
  context { n: number = input.n }
  output: number
  initial Done
  final Done output ctx.n / 2
}`

const parent = `newtype Cost = number
machine Checkout {
  context { amount: number = 4.5 divisor: number = 1 }
  events { GO(n: number, d: number) }
  guards { accepts(n: number) }
  actions { record(n: number) }
  actors { quote(cost: Cost): number fails unknown }
  output: number
  initial Idle
  state Idle {
    on GO [guard accepts(event.n / 2) or guard accepts(event.n / event.d)] -> Work(event.n / 2)
      assign { amount = ctx.amount + event.n * 2, divisor = event.d } / record(ctx.amount - 0.5)
  }
  state Work(start: number) {
    entry record(input.start + ctx.amount)
    invoke quote(Cost(-(input.start + 0.5) / ctx.divisor)) {
      onDone -> match event.output {
        number where event.output * 2 == -7 => Use(event.output * 2)
          assign { amount = ctx.amount - event.output } / record(event.output / 2)
        _ => Unexpected
      }
      onError -> Failed
    }
  }
  state Use(start: number) {
    invoke half: Half(n: input.start + ctx.amount) {
      onDone -> Done assign { amount = event.output + ctx.amount }
      onError -> Failed
    }
  }
  final Done output -(ctx.amount + 1)
  final Failed output -1
  final Unexpected output -2
}`

test("a standalone machine with only dynamic output includes numeric checks", async () => {
  const { implementHalf } = await compileFixture<{
    implementHalf(this: void, impl: object): AnyStateMachine
  }>(child)
  const run = (n: number) => toPromise(createActor(implementHalf({}), { input: { n } }).start())
  expect(await run(5)).toBe(2.5)
  expect(await run(-0)).toBe(0)
})

test("Pure and Effect actors use the same checked operands and pre-assignment snapshot", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(join(import.meta.dirname, "numeric-emit-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture(parent + "\n" + child, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)

test("unguarded choice branches share the selected value with target arguments and assignments", async () => {
  const { implementRoute } = await compileFixture<{
    implementRoute: (impl: object) => AnyStateMachine
  }>(`machine Route {
    input { box: { n: number } }
    context { box: { n: number } = input.box v: number = 0 }
    output: number
    events { GO }
    initial Idle
    state Idle { on GO -> Choose }
    choice Choose { match ctx.box.n {
      2 => Use(10 / ctx.box.n) assign { v = 6 / ctx.box.n }
      _ => Bad
    } }
    state Use(n: number) { after 0ms -> Done assign { v = ctx.v + input.n } }
    final Done output ctx.v
    final Bad output -1
  }`)
  let reads = 0
  const input = {
    box: {
      get n() {
        return ++reads === 1 ? 2 : 0
      },
    },
  }
  const actor = createActor(implementRoute({}), { input }).start()
  reads = 0
  const done = toPromise(actor)
  actor.send({ type: "GO" })
  expect(await done).toBe(8)
  expect(reads).toBe(1)
})

test("scalar final outputs and grouped path values cannot leak non-finite numbers", async () => {
  for (const result of ["ctx.n", "(ctx.n)", "ctx.copy"]) {
    const { implementRead } = await compileFixture<{
      implementRead: (impl: object) => AnyStateMachine
    }>(`machine Read {
      input { n: number }
      context { n: number = input.n copy: number = 0 }
      events { READ }
      output: number
      initial Start
      state Start { on READ -> Done ${result === "ctx.copy" ? "assign { copy = (ctx.n) }" : ""} }
      final Done output ${result}
    }`)
    function run(n: number) {
      const actor = createActor(implementRead({}), { input: { n } }).start()
      const done = toPromise(actor)
      actor.send({ type: "READ" })
      return done
    }
    expect(await run(-0)).toBe(0)
    for (const n of [NaN, Infinity, -Infinity])
      await expect(run(n)).rejects.toThrow(/Expected a finite number at line/)
  }
})
