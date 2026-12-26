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
    ],
    { cwd: "examples/packages/werewolf-configurable", timeout: 35000, encoding: "utf8" },
  )
  expect(output).toMatch(/^# pass [1-9]\d*\r?$/m)
}, 45000)
