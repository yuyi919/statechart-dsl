import { readFileSync } from "node:fs"
import { posix } from "node:path"

interface Policy {
  layers: Record<string, string>
  allow: Record<string, readonly string[]>
  entries: Record<string, readonly string[]>
  baseline: string
}

interface Exception {
  rule: string
  path: string
  target?: string
  kind?: string
  from?: string
  to?: string
}

const inside = (path: string, dir: string) => path === dir || path.startsWith(dir + "/")

// Reuse the local matrix with the AST visitor, including its dynamic imports.
// Only treat explicitly declared directory entries as implicit index imports.
function ownership(config: Policy, exceptions: readonly Exception[]) {
  const owners = Object.entries(config.layers).sort(([a], [b]) => b.length - a.length)
  const layer = (path: string) => owners.find(([prefix]) => inside(path, prefix))?.[1]
  const bridges = exceptions.filter((item) => item.rule === "layer")
  const boundaries = Object.entries(config.entries)

  function targetOf(file: string, id: string) {
    const path = posix.join(posix.dirname(file), id).replace(/\/$/, "")
    if (config.entries[path]?.includes("index.ts")) return path + "/index.ts"
    if (!posix.extname(path)) return path + ".ts"
    return path.replace(/\.([cm]?)js(x?)$/, ".$1ts$2")
  }

  function violation(from: string, to: string, typeOnly: boolean) {
    for (const [dir, entries] of boundaries) {
      if (!inside(from, dir) && inside(to, dir) && !entries.includes(to.slice(dir.length + 1)))
        return "use a public entry of " + dir
    }
    const owner = layer(from)
    const target = layer(to)
    if (!owner || !target) return "use a public package entry"
    if (owner === target || config.allow[owner]?.includes(target)) return
    const kind = typeOnly ? "type" : "value"
    if (
      bridges.some(
        (item) =>
          item.path === from &&
          item.target === to &&
          item.kind === kind &&
          item.from === owner &&
          item.to === target,
      )
    )
      return
    return owner + " cannot import " + target + " — use the inner contract or inject the adapter"
  }

  return { layer, targetOf, violation }
}

export function readOwnership() {
  const config = JSON.parse(
    readFileSync(".agents/module-boundaries/boundaries.config.json", "utf8"),
  ) as Policy
  const { entries } = JSON.parse(readFileSync(config.baseline, "utf8")) as { entries: Exception[] }
  return ownership(config, entries)
}
