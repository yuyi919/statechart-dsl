import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import {
  compileStatechartSourceToMermaid,
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { compileFixture } from "./compile-fixture.js"

const file = join(import.meta.dirname, "../../../examples/models/features/stock-reservation.sc")
const stock = readFileSync(file, "utf8")

test("a routing decision keeps its selector and arm conditions in the IR", async () => {
  const [doc] = await loadDocuments([file])
  expect(doc!.diagnostics).toEqual([])
  const machine = compileModuleIR(doc!.parseResult.value).machines.find(
    (m) => m.name === "StockReservation",
  )
  const [checking, availability, partial] = machine!.states
  const [done, failed] = checking!.invokes[0]!.branches
  expect(done).toMatchObject({
    kind: "onDone",
    match: {
      selector: "event.output",
      arms: [
        { target: "Reserved", where: { kind: "compare", op: ">=" } },
        { target: "Availability", assignments: [{ name: "available" }] },
        { target: "Refused", actions: [{ name: "reject" }] },
      ],
    },
  })
  expect(failed).toMatchObject({ kind: "onError", target: "Offline" })
  expect(failed).not.toHaveProperty("match")
  expect(availability!.choice!.arms[0]!.where).toMatchObject({ kind: "compare", op: ">" })
  expect(partial!.transitions[0]).toMatchObject({
    kind: "match",
    ruleset: "offer",
    arms: [{ where: { kind: "and" } }, { target: "Partial" }],
  })
})

test("browser tools show guarded edges and evaluate only the selector rule", async () => {
  expect((await validateStatechartSource(stock)).diagnostics).toEqual([])
  const structure = (await outlineStatechartSource(stock)).machines[0]!.structure
  expect(structure).toMatchObject({ dataOnly: false, effectsExecuted: false, definition: null })
  const { mermaid } = await compileStatechartSourceToMermaid(stock)
  expect(mermaid).toContain(
    "Checking --> Reserved : onDone [event.output => Result.Ok(n) where n >= ctx.requested] / action reserve",
  )
  expect(mermaid).toContain(
    "Checking --> Availability : onDone [event.output => Result.Ok(n)] / assign available",
  )
  expect(mermaid).toContain(
    "Availability --> Partial : choice Availability [ctx.available => _ where ctx.available > 0]",
  )
  expect(mermaid).toContain(
    "Partial --> Reserved : ACCEPT [offer => Option.Some(n) where (facts.positive and n <= ctx.available)]",
  )
  expect(mermaid).not.toContain("targetless")
  for (const units of [0, 1, 8]) {
    const live = await evalStatechartSource(stock, {
      context: { requested: 3, available: 2 },
      event: { type: "ACCEPT", units },
    })
    expect(live.ok).toBe(true)
    expect(live.results.offer).toMatchObject({
      value: { _adt: "Option", _tag: "Some", value: units },
      facts: { positive: units > 0 },
      matchedArms: [{ ruleId: "offer#0" }],
    })
  }
})

test("Mermaid retains invocation guards and nested conditions without copying comments", async () => {
  const source = `machine M {
    guards { ready }
    actors { load: Option<number> }
    initial A
    state A { invoke load {
      onDone [ready] -> match event.output {
        _ where not (event.output is Option.Some(n) where n /* hidden */ > 2) => B
        _ => C
      }
      onDone -> A
    } }
    final B
    final C
  }`
  const { mermaid } = await compileStatechartSourceToMermaid(source)
  expect(mermaid).toContain(
    "A --> B : onDone [ready] [event.output => _ where not (event.output is Option.Some(n) where n > 2)]",
  )
  expect(mermaid).not.toContain("hidden")
})

test.each([
  "actors { fetch: number } initial A state A { invoke fetch { onDone -> match event.output { _ => B } } }",
  'events { E } ruleset flag -> boolean { _ => true } initial A state A { on E -> match flag { true where event.type == "E" => A _ => B } }',
])("v5 rejects new routing before it can drop a condition or target", async (body) => {
  await expect(compileFixture(`machine M { ${body} final B }`, "v5")).rejects.toThrow(
    /v5.*onDone match.*where.*--target v6/,
  )
})
