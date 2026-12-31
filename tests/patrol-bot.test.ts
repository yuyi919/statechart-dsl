import { execFileSync } from "node:child_process"
import { expect, test } from "vite-plus/test"

type Step = {
  event: string
  sample: number | string | null
  state: string
  energy: number
  first: { A: number | null; B: number | null }
  outcome: string
  progress: number
  matched: string[]
  added: string[]
  delta: number
  mask: string[]
}

test("PatrolBot replays the same probes through generated and live machines on XState and Effect", () => {
  const output = execFileSync(
    process.execPath,
    ["--disallow-code-generation-from-strings", "examples/packages/patrol-bot/run.mjs", "--json"],
    { encoding: "utf8", timeout: 35000 },
  )
  const routes = JSON.parse(output) as Record<string, Step[]>
  const steps = routes.complete!
  expect(steps.map((s) => s.sample)).toEqual([null, 0, 0, 5, null])
  expect(steps.map((s) => s.event)).toEqual(["START", "PROBE_A", "PROBE_A", "PROBE_B", "RETURN"])
  expect(steps.map((s) => s.energy)).toEqual([4, 3, 2, 1, 0])
  expect(steps.map((s) => s.progress)).toEqual([0, 1, 1, 2, 2])
  expect(steps.map((s) => s.delta)).toEqual([0, 1, 0, 1, 0])
  expect(steps.map((s) => s.added)).toEqual([[], ["progress#0"], [], ["progress#1"], []])
  expect(steps.at(-1)?.first).toEqual({ A: 0, B: 5 })
  expect(steps.map((s) => s.outcome)).toEqual([
    "idle",
    "accepted",
    "repeat",
    "accepted",
    "accepted",
  ])

  for (const [name, route] of Object.entries(routes)) {
    const early = name === "early"
    expect(route.map((s) => s.energy)).toEqual(early ? [4, 3, 2, 1] : [4, 3, 2, 1, 0])
    for (const step of route.slice(0, -1)) {
      expect(step.state).toBe("Ready")
      expect(step.mask).toEqual(step.energy === 1 ? ["RETURN"] : ["PROBE_A", "PROBE_B", "RETURN"])
    }
    expect(route.at(-1)).toMatchObject({ event: "RETURN", state: "Home", mask: [], delta: 0 })
  }
  const outcomes = (name: string) => routes[name]!.slice(1, -1).map((s) => s.outcome)
  expect(outcomes("missing")).toEqual(["accepted", "repeat", "missing"])
  expect(routes.missing!.at(-1)).toMatchObject({ progress: 1, first: { A: 0, B: null } })
  expect(outcomes("boundaries")).toEqual(["undefined", "out-of-range", "out-of-range"])
  expect(routes.boundaries!.at(-1)?.progress).toBe(0)
  expect(outcomes("reverse")).toEqual(["accepted", "accepted", "repeat"])
  expect(routes.reverse![2]).toMatchObject({
    matched: ["progress#0", "progress#1"],
    added: ["progress#0"],
    delta: 1,
  })
  expect(routes.reverse!.at(-1)?.first).toEqual({ A: 100, B: 0 })
  expect(outcomes("early")).toEqual(["accepted", "out-of-range"])
  expect(routes.early!.at(-1)).toMatchObject({ progress: 1, first: { A: 2, B: null } })
  expect(outcomes("failures")).toEqual(["refused", "failed", "accepted"])
  expect(routes.failures!.at(-1)?.first).toEqual({ A: 0.5, B: null })
  expect(outcomes("cancel")).toEqual(["cancelled", "cancelled", "accepted"])
  expect(routes.cancel!.slice(1, -1).map((s) => s.sample)).toEqual(["cancel-ok", "cancel-error", 5])
  expect(routes.cancel!.at(-1)?.first).toEqual({ A: null, B: 5 })
}, 45000)
