import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Command } from "commander"
import { expect, test, vi } from "vite-plus/test"

test("v5 checks all selected machines before overwriting any v6 output", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-v5-directory-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, "a.sc"), "machine Legacy { initial input final input }")
  writeFileSync(
    join(dir, "b.sc"),
    "machine Checkout { input { id: string } initial done final done }",
  )
  const previous = join(dir, "legacy.machine.ts")
  writeFileSync(previous, "// existing v6 output")
  const parse = vi.spyOn(Command.prototype, "parse").mockReturnThis()
  try {
    await import("../src/cli/main.js")
    const cli = parse.mock.contexts[0]
    expect.assert(cli instanceof Command)
    const writeErr = vi.fn()
    cli.exitOverride().configureOutput({ writeErr })
    await expect(
      cli.parseAsync(["generate", dir, "-d", dir, "--target", "v5"], { from: "user" }),
    ).rejects.toMatchObject({ exitCode: 1 })
    expect(writeErr).toHaveBeenCalledWith(expect.stringMatching(/v5.*Checkout/))
    expect(readFileSync(previous, "utf8")).toBe("// existing v6 output")
  } finally {
    parse.mockRestore()
  }
})
