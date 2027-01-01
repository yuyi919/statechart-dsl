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

function expectCheckoutBuild(result: Plan, consumer: string) {
  expect(result["apps/web#emit:checkout"]?.dependsOn?.map(slash)).toEqual([
    "packages/statechart-compiler#build:unit",
  ])
  expect(result["apps/web#build:checkout"]?.dependsOn?.map(slash)).toEqual([
    "apps/web#emit:checkout",
  ])
  expect(result[consumer]?.dependsOn?.map(slash)).toContain("apps/web#build:checkout")
  expect(result[consumer]?.dependsOn?.map(slash)).toContain(
    "examples/packages/effect-consumer#build:unit",
  )
}

test("development prepares checkout before starting watchers", () => {
  expectCheckoutBuild(plan("dev:stack"), "dev:stack")
})

test("one Web build compiles statecharts via compiler package and skips the unrelated Server", () => {
  const web = JSON.parse(readFileSync("apps/web/package.json", "utf8")) as { name: string }
  const result = plan(`${web.name}#build:unit`)
  expectCheckoutBuild(result, "apps/web#build:unit")
  expect(Object.keys(result).sort()).toEqual(
    [
      "apps/web#build:unit",
      "apps/web#emit:checkout",
      "apps/web#build:checkout",
      "apps/web#compile:statecharts",
      "examples/packages/effect-consumer#build:unit",
      "examples/packages/effect-consumer#emit:checkout",
      "examples/packages/effect-services#build:unit",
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
      "examples/packages/agent-action-gate#build:unit",
      "examples/packages/effect-consumer#build:unit",
      "examples/packages/effect-consumer#emit:checkout",
      "examples/packages/effect-services#build:unit",
      "examples/packages/patrol-bot#build:unit",
      "examples/packages/werewolf#build:unit",
      "examples/packages/werewolf-configurable#build:unit",
      "apps/server#build:unit",
      "apps/vscode#build:unit",
      "packages/reasoner#build:unit",
      "apps/web#build:unit",
      "apps/web#emit:checkout",
      "apps/web#build:checkout",
      "apps/web#compile:statecharts",
      "packages/statechart-compiler#langium:generate",
      ...libraries,
    ].sort(),
  )
  const tasks = Object.fromEntries(
    Object.entries(expanded).map(([key, task]) => [slash(key), task]),
  )
  expect(tasks["apps/vscode#build:unit"]?.dependsOn?.map(slash)).toEqual([
    "packages/statechart-compiler#build:unit",
  ])
  for (const example of ["agent-action-gate", "patrol-bot", "werewolf", "werewolf-configurable"]) {
    expect(tasks[`examples/packages/${example}#build:unit`]?.dependsOn?.map(slash)).toEqual([
      "packages/statechart-compiler#build:unit",
    ])
  }
  const chain = [
    "packages/statechart-compiler#build:unit",
    "examples/packages/effect-services#build:unit",
    "examples/packages/effect-consumer#emit:checkout",
    "examples/packages/effect-consumer#build:unit",
  ]
  chain.slice(1).forEach((name, index) => {
    expect(tasks[name]?.dependsOn?.map(slash)).toContain(chain[index])
  })
  const preflight = ["check:workspace", "smoke:packages", "test:workspace"]
  for (const task of ["check:workspace", "smoke:packages"])
    expect(result[task]?.dependsOn).toEqual(["build:workspace"])
  expect(result["test:workspace"]?.dependsOn?.sort()).toEqual([
    "audit:boundaries",
    "build:workspace",
  ])
  expect(result["verify:workspace"]?.dependsOn?.sort()).toEqual(preflight)
})
