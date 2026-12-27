import { readFileSync } from "node:fs"
import { expect, test } from "vite-plus/test"
import { parse } from "yaml"
import { nextBeta } from "../scripts/beta-version.ts"

const name = "@stateclause/compiler"
const plan = [
  { name: "stateclause", newVersion: "0.1.4" },
  { name, newVersion: "0.4.0" },
]
const registry = (...versions: string[]) => ({
  name,
  versions: Object.fromEntries(versions.map((version) => [version, {}])),
})

test("select the compiler plan and advance the largest published beta number, independent of tags", () => {
  expect(nextBeta(plan, registry("0.0.0-stage", "0.4.0-beta.0"))).toBe("0.4.0-beta.1")
  expect(nextBeta(plan, registry("0.3.0-beta.99", "0.3.0"))).toBe("0.4.0-beta.0")
  expect(nextBeta(plan, registry("0.4.0-beta.10", "0.4.0-beta.2", "0.4.0-alpha.47"))).toBe(
    "0.4.0-beta.11",
  )
})

test("do not invent a release, overwrite a stable line or fall back on registry errors", () => {
  for (const target of [undefined, "0.4.0-beta.0", "invalid", "0.4.0+build"]) {
    expect(() =>
      nextBeta(target ? [{ name, newVersion: target }] : plan.slice(0, 1), registry("0.3.0")),
    ).toThrow()
  }
  for (const bad of [
    {},
    { ...registry("0.3.0"), name: "stateclause" },
    registry(),
    registry("invalid"),
    registry("0.4.0"),
    registry("0.4.0-beta.1.2"),
    registry("0.5.0-beta.0"),
    registry("0.4.0-beta.9007199254740991"),
  ])
    expect(() => nextBeta(plan, bad)).toThrow()
})

test("only a manual master build can hand a checked archive to the OIDC publisher", () => {
  const workflow = parse(readFileSync(".github/workflows/publish.yml", "utf8"))
  expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"])
  expect(workflow.concurrency).toEqual({ group: "npm-compiler-beta", "cancel-in-progress": false })
  expect(workflow.permissions).toEqual({ contents: "read" })
  const { build, publish, verify } = workflow.jobs
  expect(build.if).toContain("github.repository == 'yuyi919/stateclause'")
  expect(build.if).toContain("github.ref == 'refs/heads/master'")
  expect(build.steps).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ run: "pnpm run verify" }),
      expect.objectContaining({ run: "node scripts/check-generated.mjs" }),
      expect.objectContaining({ run: "pnpm run beta:dry-run" }),
    ]),
  )
  expect(publish.needs).toBe("build")
  expect(publish.permissions).toEqual({ "id-token": "write" })
  expect(verify.needs).toContain("publish")
  for (const job of [build, verify]) expect(job.permissions?.["id-token"]).toBeUndefined()
  const publishSteps = JSON.stringify(publish.steps)
  expect(publishSteps).toContain("npm publish")
  expect(publishSteps).toContain("--tag beta")
  expect(publishSteps).toContain(".gitHead == env.GITHUB_SHA")
  expect(publishSteps).toContain("sha512-")
  expect(publishSteps).toContain("refs/heads/master")
  expect(publishSteps).not.toMatch(/actions\/checkout|npm (?:stage|dist-tag|install)|NPM_TOKEN/)
  expect(JSON.stringify(verify.steps)).toContain("@stateclause/compiler@beta")
})
