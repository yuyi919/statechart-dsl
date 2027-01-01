import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { posix } from "node:path"

const extensions = [".ts", ".tsx", ".mts", ".cts"]
const builtins = new Set([".git", "node_modules", "dist", "build", "coverage", "generated"])
const isTest = path => /(^|\/)(__tests__|tests?)(\/|$)|\.(spec|test)\.[cm]?tsx?$/.test(path)

function sources({ roots = ["."], exclude = [] }) {
  const paths = new Set()
  function walk(path) {
    if (path.split("/").some(part => builtins.has(part)) ||
        exclude.some(prefix => path === prefix || path.startsWith(prefix + "/"))) return
    const stat = lstatSync(path)
    if (stat.isDirectory()) {
      for (const name of readdirSync(path)) walk(posix.join(path, name))
    } else if (stat.isFile() && /\.(?:tsx?|[cm]ts)$/.test(path) && !/\.d\.[cm]?ts$/.test(path)) {
      paths.add(path)
    }
  }
  for (const root of roots) {
    let dir = "."
    for (const component of root.split("/")) {
      dir = posix.join(dir, component)
      if (lstatSync(dir).isSymbolicLink()) throw Error("Symlink in source root: " + root)
    }
    walk(root)
  }
  return [...paths].sort((a, b) => a.localeCompare(b, "en"))
}

function resolveLocal(path, id, paths) {
  const key = posix.join(posix.dirname(path), id)
  if (paths.has(key)) return key
  if (/\.[cm]js$/.test(key)) {
    const mapped = key.slice(0, -2) + "ts"
    return paths.has(mapped) ? mapped : undefined
  }
  const base = key.replace(/\.jsx?$/, "")
  for (const candidate of [base, posix.join(base, "index")]) {
    for (const ext of extensions) if (paths.has(candidate + ext)) return candidate + ext
  }
}

// Only ordinary top-level static declarations. No alias, JSX, template,
// package exports or compiler resolution claims. Keep coordinates for review.
// A type modifier must leave a binding before "from". In 'import type from "..."'
// the binding itself is named type. Punctuation can delimit keywords without spaces.
const bindings = /(?:[\w$]+\s*,\s*)?(?:[\w$]+|\{[^{};"'`]*\}|\*(?:\s*as\s+[\w$]+)?)/
const declaration = new RegExp(
  String.raw`^[ \t]*(?:import|export)(?![\w$])\s*(?:(?:(type)(?![\w$])\s*)?${bindings.source}\s*from\s*)?["']([^"'\r\n]+)["']`, "gm"
)

export function scan(config) {
  const paths = sources(config)
  const known = new Set(paths), edges = new Map(), skipped = [], sizes = []
  let external = 0
  for (const path of paths) {
    const source = readFileSync(path, "utf8")
    const lines = source ? source.replace(/\r?\n$/, "").split(/\r?\n/) : []
    const sections = lines.filter(line => /^\s*\/\/\s*-{3,}\s+[^-\s].*?\s+-{3,}\s*$/.test(line)).length
    sizes.push({ path, test: isTest(path), lines: lines.length, sections })
    for (const [index, line] of lines.entries()) {
      if (/\b(?:import|require)\s*\(/.test(line)) skipped.push({ path, line: index + 1, reason: "non-static" })
    }
    for (const m of source.matchAll(declaration)) {
      const id = m[2]
      if (!id.startsWith(".")) { external++; continue }
      const line = source.slice(0, m.index).split("\n").length
      const target = resolveLocal(path, id, known)
      if (!target) {
        skipped.push({ path, line, id, reason: id.includes("?") ? "resource" : "unresolved" })
        continue
      }
      const kind = m[1] ? "type" : "value"
      const key = JSON.stringify([path, target, kind])
      if (!edges.has(key)) edges.set(key, { path, target, kind, line })
    }
  }
  return { paths, sizes, edges: [...edges.values()], skipped, external }
}
