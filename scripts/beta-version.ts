import assert from "node:assert/strict"
import semver from "semver"

export const compiler = "@stateclause/compiler"
export const registry = "https://registry.npmjs.org/"

type Release = { name: string; newVersion?: string }

// Use every public version. A dist-tag can move backwards or be absent.
export function nextBeta(releases: readonly Release[], metadata: unknown): string {
  const target = releases.find((release) => release.name === compiler)?.newVersion
  assert(target, `No pending Changeset for ${compiler}`)
  assert(
    semver.valid(target) === target && !semver.prerelease(target),
    `Expected a stable target, got ${target}`,
  )
  assert(
    metadata && typeof metadata === "object" && "name" in metadata && metadata.name === compiler,
    "Registry returned metadata for the wrong package",
  )
  assert(
    "versions" in metadata && metadata.versions && typeof metadata.versions === "object",
    "Missing npm version history",
  )
  const versions = Object.keys(metadata.versions)
  assert(versions.length, "No public version history")
  const prefix = `${target}-beta.`
  let next = 0
  for (const version of versions) {
    assert(semver.valid(version) === version, `Unexpected npm version: ${version}`)
    assert(semver.lt(version, target), `Target ${target} is stale: npm already has ${version}`)
    if (!version.startsWith(prefix)) continue
    const index = version.slice(prefix.length)
    assert(/^\d+$/.test(index), `Unexpected beta version: ${version}`)
    next = Math.max(next, Number(index) + 1)
  }
  assert(Number.isSafeInteger(next), "Beta number out of range")
  return prefix + next
}

export async function planBeta(releases: readonly Release[]): Promise<string> {
  const response = await fetch(registry + compiler.replace("/", "%2f"), {
    headers: { "Cache-Control": "no-cache" },
    signal: AbortSignal.timeout(30_000),
  })
  assert(response.ok, `Cannot read npm version history (HTTP ${response.status})`)
  return nextBeta(releases, await response.json())
}
