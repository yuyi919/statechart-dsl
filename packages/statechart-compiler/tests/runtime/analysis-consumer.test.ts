import { assert, expect, test } from "vite-plus/test"
import {
  analyzeStatechartSource,
  outlineStatechartSource,
  type AnalysisSourceReport,
  type RuleConditionView,
} from "@stateclause/compiler"
import { analyzeStatechartSource as analyzeInBrowser } from "@stateclause/compiler/browser"

const point = 'ctx.failures == 4 => "inspect"'
const range = 'ctx.failures >= 2 and ctx.failures <= 6 => "cool"'
const source = `// 🧭
machine Retry {
  context { failures: number = 0 }
  events { FAILED RESET }
  guards { online }
  actions { audit(n: number) }
  ruleset route -> string {
    | ${point}
    | ${range}
    | _ => "retry"
  }
  initial Session
  state Session {
    initial Open
    state Open {
      on RESET [guard online] -> Open assign { failures = 0 }
      on FAILED -> match route {
        | "inspect" => Review / audit(ctx.failures)
        | "cool" => Cooling
        | _ => Open assign { failures = ctx.failures + 1 }
      }
    }
    final Review
    final Cooling
  }
}`.replaceAll("\n", "\r\n")

// A consumer of this particular policy accepts only an integer comparison or
// their intersection. Unknown predicates must not silently become a fallback.
function matches(condition: RuleConditionView, n: number): boolean {
  if (condition.kind === "and") return matches(condition.left, n) && matches(condition.right, n)
  if (
    condition.kind === "compare" &&
    condition.subject.kind === "path" &&
    condition.subject.path === "ctx.failures" &&
    condition.right.kind === "literal" &&
    typeof condition.right.value === "number"
  ) {
    const bound = condition.right.value
    if (condition.op === "==") return n === bound
    if (condition.op === ">=") return n >= bound
    if (condition.op === "<=") return n <= bound
  }
  throw new Error("Outside this consumer's condition subset")
}

function targets(report: AnalysisSourceReport, counts: number[]) {
  assert(report.ok && report.schemaVersion === 1)
  const machine = report.view.machines.find((m) => m.name === "Retry")!
  const session = machine.states.find((s) => s.path === machine.initial)!
  const open = session.children.find((s) => s.name === session.initial)!
  const edge = open.transitions.find((t) => t.kind === "match" && t.event === "FAILED")
  assert(edge?.kind === "match")
  const rule = machine.rulesets.find((r) => r.name === edge.ruleset)!
  assert(rule.strategy === "first")
  return counts.map((n) => {
    const arm = rule.arms.find((a) => a.wildcard || matches(a.condition, n))
    assert(arm?.result.kind === "literal")
    const result = arm.result.value
    const branch = edge.arms.find(({ pattern, where }) => {
      assert(!where && (pattern.kind === "wildcard" || pattern.kind === "literal"))
      return pattern.kind === "wildcard" || pattern.value === result
    })
    assert(branch?.target)
    return branch.target
  })
}

test("both package entries publish the same frozen JSON view for a policy requiring host slots", async () => {
  const outline = await outlineStatechartSource(source)
  expect(outline.machines[0]!.structure).toMatchObject({ dataOnly: false, definition: null })
  const report = await analyzeStatechartSource(source)
  assert(report.ok, JSON.stringify(report.diagnostics))
  expect(report).toMatchObject({ schemaVersion: 1, effectsExecuted: false, diagnostics: [] })
  expect(await analyzeInBrowser(source)).toStrictEqual(report)
  expect(JSON.parse(JSON.stringify(report))).toStrictEqual(report)

  function checkFrozen(value: unknown) {
    if (!value || typeof value !== "object") return
    expect(Object.isFrozen(value)).toBe(true)
    for (const nested of Object.values(value)) checkFrozen(nested)
  }
  checkFrozen(report)
  const retry = report.view.machines[0]!
  const session = retry.states[0]!
  const open = session.children[0]!
  const excerpt = (s: { start: number; end: number; line: number }) => {
    expect(source.slice(0, s.start).split("\n")).toHaveLength(s.line)
    return source.slice(s.start, s.end)
  }
  expect(excerpt(retry.initialSource!)).toBe("Session")
  expect(excerpt(session.initialSource!)).toBe("Open")
  expect(open.path).toBe("Session.Open")
  const [reset, failure] = open.transitions
  assert(reset?.kind === "event" && failure?.kind === "match")
  expect(reset).toMatchObject({
    event: "RESET",
    guard: { name: "online" },
    target: "Session.Open",
    assignments: [{ name: "failures", value: { kind: "literal", value: 0 } }],
  })
  expect(excerpt(reset.guard!.source)).toBe("guard online")
  expect(excerpt(failure.source)).toContain("on FAILED -> match route")
  expect(excerpt(failure.arms[0]!.actions[0]!.source)).toBe("audit(ctx.failures)")
  expect(excerpt(failure.arms.at(-1)!.source)).toContain("_ => Open")
  const arms = retry.rulesets[0]!.arms
  expect(arms.map((a) => a.wildcard)).toEqual([false, false, true])
  expect(excerpt(arms[1]!.conditionSource!)).toBe("ctx.failures >= 2 and ctx.failures <= 6")
  expect(excerpt(arms[2]!.source)).toContain('_ => "retry"')
  // @ts-expect-error The declaration keeps nested arrays read-only.
  expect(() => open.transitions.pop()).toThrow()
})

test("a downstream interval check detects a single exception, its move and its shadowing", async () => {
  const counts = [1, 2, 3, 4, 5, 6, 7]
  const cooled = "Session.Cooling"
  const exception = "Session.Review"
  const retry = "Session.Open"
  async function inspect(text: string) {
    const routes = targets(await analyzeInBrowser(text), counts)
    const exceptions = counts.filter((count, i) => count >= 2 && count <= 6 && routes[i] !== cooled)
    return { routes, exceptions }
  }
  expect(await inspect(source)).toEqual({
    routes: [retry, cooled, cooled, exception, cooled, cooled, retry],
    exceptions: [4],
  })
  expect(await inspect(source.replace("== 4", "== 5"))).toEqual({
    routes: [retry, cooled, cooled, cooled, exception, cooled, retry],
    exceptions: [5],
  })
  const reversed = source.replace(point, "TEMP").replace(range, point).replace("TEMP", range)
  expect(await inspect(reversed)).toEqual({
    routes: [retry, cooled, cooled, cooled, cooled, cooled, retry],
    exceptions: [],
  })
  await expect(inspect(source.replace("== 4", "!= 4"))).rejects.toThrow("condition subset")
})
