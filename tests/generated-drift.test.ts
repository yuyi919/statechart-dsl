import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, expect } from "vite-plus/test"

test("CI reports changed, deleted and untracked generated files", () => {
  const cwd = mkdtempSync(join(tmpdir(), "generated drift-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd })
  const check = () =>
    spawnSync(process.execPath, [join(import.meta.dirname, "../scripts/check-generated.mjs")], {
      cwd,
      encoding: "utf8",
    })
  const dirs = ["packages/example", "apps/web/src/generated"]
  try {
    git("init", "--quiet")
    for (const dir of dirs) {
      mkdirSync(join(cwd, dir), { recursive: true })
      for (const file of ["changed.ts", "deleted.ts"])
        writeFileSync(join(cwd, dir, file), "original")
    }
    git("add", ".")
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "Baseline",
    )
    expect(check().status).toBe(0)
    for (const dir of dirs) {
      writeFileSync(join(cwd, dir, "changed.ts"), "changed")
      rmSync(join(cwd, dir, "deleted.ts"))
      writeFileSync(join(cwd, dir, "new.ts"), "new")
    }
    const result = check()
    expect(result.status).toBe(1)
    for (const dir of dirs) {
      expect(result.stderr).toContain(` M ${dir}/changed.ts`)
      expect(result.stderr).toContain(` D ${dir}/deleted.ts`)
      expect(result.stderr).toContain(`?? ${dir}/new.ts`)
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20000)
