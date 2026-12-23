import { execFileSync } from "node:child_process"

const changes = execFileSync(
  "git",
  [
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
    "--",
    "packages",
    "apps/web/src/generated",
    "examples/packages/npm-example",
  ],
  { encoding: "utf8" },
)
if (changes) {
  console.error("Generated file drift:\n" + changes)
  process.exitCode = 1
}
