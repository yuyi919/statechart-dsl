import { lstatSync, readFileSync } from "node:fs"
import { isBuiltin } from "node:module"
import { resolve } from "node:path"

export interface ServiceBinding {
  module: string
  export: string
  version: string
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function readServices(file: string): Record<string, unknown> {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return {}
  if (!stat.isFile()) throw new Error(file + ": expected a regular file")
  const text = readFileSync(file, "utf8")
  let config: unknown
  try {
    config = JSON.parse(text)
  } catch (cause) {
    throw new Error(file + ": invalid JSON", { cause })
  }
  if (!object(config)) throw new Error(file + ": expected an object")
  if (config.services === undefined) return {}
  if (!object(config.services)) throw new Error(file + ": services must be an object")
  return config.services
}

const packagePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
const reserved = new Set([
  "xstate",
  "@xstate/effect",
  "effect",
  "vite-plus",
  "typescript",
  "node_modules",
  "favicon.ico",
])

// Accept an exact SemVer with an optional caret or tilde. Never pass install URLs
// or package-manager protocols through to the generated manifest.
function peerVersion(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 256) return false
  const match = /^[~^]?(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+([\w.-]+))?$/.exec(value)
  if (!match) return false
  const [prerelease, build] = match.slice(4)
  const identifier = /^[a-zA-Z0-9-]+$/
  return (
    match.slice(1, 4).every((n) => !/^0\d/.test(n) && Number.isSafeInteger(Number(n))) &&
    (prerelease === undefined ||
      prerelease.split(".").every((s) => identifier.test(s) && !/^0\d+$/.test(s))) &&
    (build === undefined || build.split(".").every((s) => identifier.test(s)))
  )
}

/** Call only for the Effect target. The DSL supplies logical names, never module paths. */
export function readServiceBindings(
  directory: string,
  requirements: Iterable<string>,
  packageName: string,
) {
  const file = resolve(directory, "stateclause.module.json")
  const services = readServices(file)
  const bindings = new Map<string, ServiceBinding>()
  const peers = new Map<string, string>()
  for (const name of new Set(requirements)) {
    const path = file + ": services." + name
    const entry = services[name]
    if (!Object.hasOwn(services, name) || !object(entry))
      throw new Error(path + " must map to a host service")
    const { module, export: symbol, version, kind } = entry
    if (kind !== undefined && kind !== "value") throw new Error(path + ".kind must be value")
    if (
      typeof module !== "string" ||
      module.length > 214 ||
      !packagePattern.test(module) ||
      module === packageName ||
      reserved.has(module) ||
      isBuiltin(module)
    )
      throw new Error(path + ".module must name a distinct npm host package")
    if (typeof symbol !== "string" || !/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(symbol))
      throw new Error(path + ".export must name a service value")
    if (!peerVersion(version))
      throw new Error(path + ".version must be a SemVer optionally prefixed by ^ or ~")
    if (peers.has(module) && peers.get(module) !== version)
      throw new Error(path + ".version conflicts with " + module + "@" + peers.get(module))
    peers.set(module, version)
    bindings.set(name, { module, export: symbol, version })
  }
  return { bindings, peerDependencies: Object.fromEntries(peers) }
}
