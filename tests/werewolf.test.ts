import { execFileSync } from "node:child_process"
import { expect, test } from "vite-plus/test"

const root = "examples/packages/werewolf"
const run = (...args: string[]) =>
  execFileSync(process.execPath, ["--disallow-code-generation-from-strings", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 35_000,
  })

test("all five machines have zero host rule slots and speech text is transient", () => {
  const report = JSON.parse(
    run(
      "../../../packages/statechart-compiler/dist/cli/main.mjs",
      "outline",
      "../../models/werewolf",
      "--json",
    ),
  ) as {
    ok: boolean
    files: {
      diagnostics: unknown[]
      machines: {
        name: string
        contextFields: string[]
        actors: string[]
        guards: string[]
        actions: string[]
      }[]
    }[]
  }
  expect(report.ok).toBe(true)
  expect(report.files.flatMap((file) => file.diagnostics)).toEqual([])
  const machines = report.files.flatMap((file) => file.machines)
  expect(machines).toHaveLength(5)
  for (const machine of machines) {
    expect([machine.actors, machine.guards, machine.actions], machine.name).toEqual([[], [], []])
  }
  expect(Object.fromEntries(machines.map((m) => [m.name, m.contextFields]))).toMatchObject({
    WerewolfGame: [
      "deal",
      "life",
      "day",
      "stock",
      "stage",
      "primary",
      "poison",
      "origin",
      "gunner",
      "finished",
      "winner",
    ],
    SpeechPhase: ["life", "current", "by", "kind", "size", "reply"],
  })
}, 15_000)

test("real Pure and Effect actors agree and every public, private and audit prefix replays", () => {
  const report = run("--test", "--test-reporter=tap", "test/game.test.mjs")
  expect(report).toMatch(/^# pass [1-9]\d*\r?$/m)
}, 45_000)

test("the local console defaults to the public board and only the judge sees the raw stream", () => {
  const screen = JSON.parse(run("demo.mjs"))
  expect(screen).toMatchObject({ result: "Draw", phase: "ended", alive: [3, 4, 5] })
  expect(screen).not.toHaveProperty("self")
  const seer = JSON.parse(run("demo.mjs", "--seat", "3", "--seq", "4"))
  expect(seer.self).toEqual({ role: "seer", inspections: [{ day: 1, target: 1, wolf: true }] })
  expect(seer.days[0].dawn).toBeNull()
  const judge = JSON.parse(run("demo.mjs", "--judge", "--seq", "4"))
  expect(judge.at(-1)).toMatchObject({ seq: 4, event: { type: "SeerInspected" } })
}, 45_000)
