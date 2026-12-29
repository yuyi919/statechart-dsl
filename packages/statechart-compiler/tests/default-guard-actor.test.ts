import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { createActor, type AnyStateMachine } from "xstate"
import { evalStatechartSource, outlineStatechartSource } from "../src/browser.js"
import { compileFixture } from "./compile-fixture.js"
import { compileDualFixture } from "./dual-fixture.js"

const desk = readFileSync(
  join(import.meta.dirname, "../../../examples/models/features/guard-defaults.sc"),
  "utf8",
)
const quota = `machine Quota {
  events { GO(packet: { n: number, divisor: number }) }
  guards {
    online
    accepts(n: number, divisor: number) { positive(n / divisor) and n <= 10 }
  }
  predicate positive(n: number) { n > 0 }
  facts { enabled = positive(1) }
  ruleset ready -> boolean { _ => facts.enabled }
  initial Waiting
  state Waiting {
    on GO [guard online and guard accepts(event.packet.n, event.packet.divisor)] -> Accepted
    on GO -> Rejected
  }
  final Accepted final Rejected
}`
const nested = `machine Nested {
  context { cap: number = 5 }
  events { TEST(n: number) }
  guards {
    accepts(n: number) { Option.Some(Option.Some(n)) is Option.Some(Option.Some(ctx)) where ctx > 0 }
    shadow(ctx: number) { ctx > 0 }
    cap(n: number) { n <= ctx.cap }
  }
  initial Waiting
  state Waiting {
    on TEST [guard accepts(event.n) and guard shadow(event.n) and guard cap(event.n)] -> Accepted
    on TEST -> Rejected
  }
  final Accepted final Rejected
}`

test("single-file generation and isolated tools keep default guards outside the rule API", async () => {
  const { implementRefundDesk } = await compileFixture<{
    implementRefundDesk(
      this: void,
      impl: { guards?: { fast?: (n: number) => boolean } },
    ): AnyStateMachine
  }>(desk)
  for (const [impl, expected] of [
    [{}, "Approved"],
    [{ guards: { fast: () => false } }, "Review"],
  ] as const) {
    const actor = createActor(implementRefundDesk(impl)).start()
    actor.send({ type: "REQUEST", amount: 50 })
    expect(actor.getSnapshot().value).toBe(expected)
    actor.stop()
  }
  const report = await outlineStatechartSource(desk)
  expect(report.diagnostics).toEqual([])
  expect(report.machines[0]?.contracts?.slots).toEqual([
    { kind: "guard", name: "accepting", success: "boolean", input: [], optional: true },
    {
      kind: "guard",
      name: "fast",
      success: "boolean",
      input: [{ name: "amount", type: "number" }],
      optional: true,
    },
  ])
  const isolated = await evalStatechartSource(quota, { context: {} })
  expect(isolated.ok).toBe(true)
  expect(Object.keys(isolated.results)).toEqual(["ready"])
  expect(isolated.results.ready).toMatchObject({
    value: true,
    facts: { enabled: true },
    matchedArms: [{ ruleId: "ready#0" }],
  })
})

test("Pure and Effect use exactly one selected implementation with strict optional slot types", async ({
  onTestFinished,
}) => {
  const consumer = readFileSync(join(import.meta.dirname, "default-guard-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture([desk, quota, nested].join("\n"), onTestFinished, consumer)
  const core = readFileSync(join(dest, "src/core.ts"), "utf8")
  for (const name of ["accepts", "shadow"]) {
    const signature = core
      .split("function $default$Nested$" + name + "(")[1]
      ?.split("): boolean")[0]
    expect(signature?.trim()).toMatch(/^\$arg\$\w+: number$/)
  }
  execFileSync(process.execPath, ["--disallow-code-generation-from-strings", "consumer.mjs"], {
    cwd: dest,
    stdio: "inherit",
  })
}, 60_000)
