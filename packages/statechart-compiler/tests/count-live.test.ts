import { readFileSync } from "node:fs"
import { assert, expect, test } from "vite-plus/test"
import {
  loadLiveRules,
  outlineStatechartSource,
  RuleStepLimitError,
  toReasonerFacts,
  type LiveEvalInput,
} from "../src/browser.js"

// Expand only the count body. Keep the same machine, rule IDs and source lines.
async function compareWithSum(source: string, name: string) {
  const expanded = source.replace(/strategy count -> number \{[^}]+\}/, (body) =>
    body.replace("strategy count", "strategy sum").replace(/^([ \t]*\|[^\r\n]+)$/gm, "$1 => 1"),
  )
  expect(expanded).not.toBe(source)
  const sum = await loadLiveRules(expanded)
  const count = await loadLiveRules(source)
  assert(sum.ok, JSON.stringify(sum.diagnostics))
  assert(count.ok, JSON.stringify(count.diagnostics))
  expect(count.warnings).toEqual([])
  return (input: LiveEvalInput) => {
    const baseline = sum.bundle.evaluateRuleset(name, input)
    expect(baseline.strategy).toBe("sum")
    const trace = count.bundle.evaluateRuleset(name, input, baseline.steps)
    expect(trace).toStrictEqual({ ...baseline, strategy: "count" })
    const seeds = toReasonerFacts(trace, { timestamp: 1 })
    expect(seeds).toStrictEqual(
      toReasonerFacts(baseline, { timestamp: 1 }).map((seed) => {
        const { tags } = seed.meta
        if (!tags) return seed
        return { ...seed, meta: { ...seed.meta, tags: ["count", ...tags.slice(1)] } }
      }),
    )
    expect(() => count.bundle.evaluateRuleset(name, input, baseline.steps - 1)).toThrow(
      RuleStepLimitError,
    )
    return { trace, seeds }
  }
}

test("FogHarbor progress preserves the evidence for every subset of the five clues", async () => {
  const source = readFileSync(
    new URL("../../../examples/models/fog-harbor/fog-harbor.sc", import.meta.url),
    "utf8",
  )
  const compare = await compareWithSum(source, "progress")
  const clues = ["dockClue", "boatClue", "message", "chart", "distress"]
  const [machine] = (await outlineStatechartSource(source)).machines
  expect(machine?.rulesets[0]).toStrictEqual({
    name: "progress",
    strategy: "count",
    returnType: "number",
    armCount: clues.length,
    hasWildcard: false,
  })
  for (let mask = 0; mask < 2 ** clues.length; ++mask) {
    const context: Record<string, unknown> = { feedback: "" }
    const hits: string[] = []
    for (const [i, clue] of clues.entries()) {
      const found = mask & (1 << i)
      if (found) hits.push(`progress#${i}`)
      context[clue] = found
        ? { _adt: "Option", _tag: "Some", value: "" }
        : { _adt: "Option", _tag: "None" }
    }
    const { trace, seeds } = compare({ context, event: { type: "INSPECT" } })
    expect(trace.value).toBe(hits.length)
    expect(trace.matchedArms.map((arm) => arm.ruleId)).toEqual(hits)
    expect(seeds).toEqual([
      {
        predicateName: "progress",
        args: ["user", hits.length],
        source: { kind: "base", origin: "statechart:FogHarbor.progress" },
        meta: { timestamp: 1, tags: ["count", ...hits] },
      },
      ...hits.map((id) => ({
        predicateName: "rule_contribution",
        args: ["user", "progress", id, 1],
        source: { kind: "base", origin: "statechart:FogHarbor." + id },
        meta: { timestamp: 1, tags: ["count", id] },
      })),
    ])
  }
})

test("count keeps facts and per-occurrence bindings on duplicate conditions with if", async () => {
  const compare = await compareWithSum(
    `machine M {
    events { GO(hit: Option<number>, limit: number) }
    facts(event: GO) { positive = event.limit > 0 }
    ruleset count(event: GO) strategy count -> number {
      | event.hit is Option.Some(n) if n >= event.limit
      | facts.positive
      | event.hit is Option.Some(n) if n >= event.limit
    }
  }`,
    "count",
  )
  for (const limit of [0, 1]) {
    const hit = { _adt: "Option", _tag: "Some", value: 0 }
    const { trace, seeds } = compare({ context: {}, event: { type: "GO", hit, limit } })
    expect(trace.facts).toStrictEqual({ positive: limit > 0 })
    expect(seeds[0]).toMatchObject({ predicateName: "fact_positive", args: ["user", limit > 0] })
    expect(trace.matchedArms.map((arm) => [arm.ruleId, arm.bindings, arm.result])).toEqual(
      limit > 0
        ? [["count#1", {}, 1]]
        : [
            ["count#0", { n: 0 }, 1],
            ["count#2", { n: 0 }, 1],
          ],
    )
  }
})

test("explicit absence contributes exactly one unit, with the same rule ID as sum", async () => {
  const compare = await compareWithSum(
    `machine Options {
    events { A(n: number) }
    ruleset score(event: Option<A>) strategy count -> number {
      | Some(e) if e.n > 0
      | Some(_)
      | None
    }
  }`,
    "score",
  )
  const positive = compare({
    context: {},
    event: { _adt: "Option", _tag: "Some", value: { type: "A", n: 3 } },
  })
  expect(positive.trace.matchedArms.map((a) => a.ruleId)).toEqual(["score#0", "score#1"])
  const { trace, seeds } = compare({ context: {}, event: { _adt: "Option", _tag: "None" } })
  expect(trace.matchedArms).toMatchObject([{ ruleId: "score#2", wildcard: false, result: 1 }])
  expect(seeds.map((s) => s.args)).toEqual([
    ["user", 1],
    ["user", "score", "score#2", 1],
  ])
})
