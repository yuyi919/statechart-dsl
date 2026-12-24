import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Command } from "commander"
import { expect, test, vi } from "vite-plus/test"

test("generate rejects unknown targets before changing any file in a directory", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-directory-"))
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
    const generate = cli.commands.find((command) => command.name() === "generate")
    expect.assert(generate)
    generate.exitOverride().configureOutput({ writeErr })
    await expect(
      cli.parseAsync(
        ["generate", dir, "-d", dir, "--target", "unsupported", "--impl", "--mermaid"],
        { from: "user" },
      ),
    ).rejects.toMatchObject({ exitCode: 1 })
    expect(writeErr).toHaveBeenCalledWith(
      expect.stringMatching(/--target.*unsupported.*Allowed choices are v6\./),
    )
    expect(readdirSync(dir).sort()).toEqual(["a.sc", "b.sc", "legacy.machine.ts"])
    expect(readFileSync(previous, "utf8")).toBe("// existing v6 output")
  } finally {
    parse.mockRestore()
  }
})
