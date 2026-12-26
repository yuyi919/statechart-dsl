import { execFileSync } from "node:child_process"
import { expect, test } from "vite-plus/test"

test("configurable tables replay on both XState entries", () => {
  const output = execFileSync(
    process.execPath,
    [
      "--disallow-code-generation-from-strings",
      "--test",
      "--test-reporter=tap",
      "test/day.test.mjs",
      "test/game.test.mjs",
    ],
    { cwd: "examples/packages/werewolf-configurable", timeout: 35000, encoding: "utf8" },
  )
  expect(output).toMatch(/^# pass [1-9]\d*\r?$/m)
}, 45000)

test("the configurable and fixed games agree after each command on four real actor stacks", () => {
  const output = execFileSync(
    process.execPath,
    ["--disallow-code-generation-from-strings", "scripts/compare-werewolf.mjs"],
    { encoding: "utf8", timeout: 30000 },
  )
  expect(JSON.parse(output)).toEqual({ cases: 3, steps: 30, actorsPerCase: 4 })
}, 35000)

test("one compiled program handles changing board sizes and never prints the raw log by default", () => {
  for (const size of [7, 9, 12]) {
    const run = execFileSync(
      process.execPath,
      [
        "--disallow-code-generation-from-strings",
        "examples/packages/werewolf-configurable/demo.mjs",
        "--size",
        String(size),
      ],
      { encoding: "utf8", timeout: 12000 },
    )
    const board = JSON.parse(run)
    expect(board.alive).toHaveLength(size - 4)
    expect(board.days[0].speeches).toHaveLength(size - 1)
    expect(board.result).toBe("VillageWins")
    expect(board).not.toHaveProperty("entries")
    expect(board).not.toHaveProperty("self")
  }
}, 40000)
