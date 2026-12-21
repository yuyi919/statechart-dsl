import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { expect, test } from "vite-plus/test"

type TaskNode = {
  package: string
  dependsOn?: string[]
  steps?: Array<{ plan?: Plan }>
}
type Plan = Record<string, TaskNode>

const requires = createRequire(import.meta.url)
const cliManifest = requires.resolve("vite-plus/package.json")
const { bin } = JSON.parse(readFileSync(cliManifest, "utf8")) as { bin: { vp: string } }
const cli = join(dirname(cliManifest), bin.vp)
const slash = (name: string) => name.replaceAll("\\", "/")

function plan(...args: string[]): Plan {
  const stdout = execFileSync(
    process.execPath,
    [cli, "run", "--no-cache", "--dry-run", "--json", ...args],
    { encoding: "utf8", timeout: 10_000 },
  )
  const parsed = JSON.parse(stdout) as { version: number; plan: Plan }
  expect(parsed.version).toBe(1)
  return Object.fromEntries(Object.entries(parsed.plan).map(([key, task]) => [slash(key), task]))
}

const libraries = [
  "packages/contract#build:unit",
  "packages/shared#build:unit",
  "packages/statechart-compiler#build:unit",
]

test("one Web build compiles statecharts via compiler package and skips the unrelated Server", () => {
  const web = JSON.parse(readFileSync("apps/web/package.json", "utf8")) as { name: string }
  const result = plan(`${web.name}#build:unit`)
  expect(Object.keys(result).sort()).toEqual(
    [
      "apps/web#build:unit",
      "apps/web#compile:statecharts",
      "packages/statechart-compiler#langium:generate",
      ...libraries,
    ].sort(),
  )
  expect(result["apps/web#build:unit"]?.dependsOn?.map(slash)).toContain(
    "apps/web#compile:statecharts",
  )
})

test("verification expands one workspace build and waits for all preflight tasks", () => {
  const result = plan("verify:workspace")
  const expanded = result["build:workspace"]?.steps?.find((step) => step.plan)?.plan ?? {}
  expect(Object.keys(expanded).map(slash).sort()).toEqual(
    [
      "apps/server#build:unit",
      "packages/reasoner#build:unit",
      "apps/web#build:unit",
      "apps/web#compile:statecharts",
      "packages/statechart-compiler#langium:generate",
      ...libraries,
    ].sort(),
  )
  const preflight = ["check:workspace", "smoke:packages", "test:workspace"]
  for (const task of preflight) expect(result[task]?.dependsOn).toEqual(["build:workspace"])
  expect(result["verify:workspace"]?.dependsOn?.sort()).toEqual(preflight)
})
