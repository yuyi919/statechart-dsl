#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { inspect } from "./graph.mjs"
import { scan } from "./typescript.mjs"

const defaults = { productionFiles: 10, testFiles: 20, softLines: 500, hardLines: 1000, sections: 3, tiny: 300 }
const defaultPath = ".agents/module-boundaries/boundaries.config.json"
const read = file => JSON.parse(readFileSync(file, "utf8"))
const list = items => Array.isArray(items) && items.every(i => typeof i === "string" && i.length)
const object = value => value !== null && typeof value === "object" && !Array.isArray(value)
const local = path => typeof path === "string" && path.length && !/^([/\\]|\w:)/.test(path) &&
  !path.includes("\\") && (path === "." || !path.split("/").some(p => !p || p === ".." || p === "."))

function configuration(file) {
  if (file !== undefined && !file.trim()) throw Error("Empty --config")
  const c = file !== undefined ? read(file) : { version: 1 }
  const fields = ["version", "roots", "exclude", "layers", "allow", "entries", "baseline", "thresholds"]
  if (!object(c) || c.version !== 1 || Object.keys(c).some(k => !fields.includes(k)))
    throw Error("Expected version 1 and supported config fields")
  for (const key of ["roots", "exclude"]) if (key in c && (!list(c[key]) || !c[key].every(local)))
    throw Error("Invalid repository paths in " + key)
  for (const key of ["layers", "allow", "entries", "thresholds"]) if (key in c && !object(c[key]))
    throw Error("Expected an object for " + key)
  for (const [k, v] of Object.entries(c.thresholds ?? {})) {
    if (!Object.hasOwn(defaults, k) || !Number.isSafeInteger(v) || v < 0) throw Error("Invalid threshold: " + k)
  }
  const names = new Set(Object.values(c.layers ?? {}))
  for (const [path, name] of Object.entries(c.layers ?? {})) {
    if (!local(path) || !name || typeof name !== "string" || !list(c.allow?.[name]))
      throw Error("Missing layer or allow list for " + path)
  }
  for (const [key, deps] of Object.entries(c.allow ?? {}))
    if (!names.has(key) || !list(deps) || deps.some(d => !names.has(d))) throw Error("Unknown layer in " + key)
  for (const [dir, entries] of Object.entries(c.entries ?? {}))
    if (dir === "." || !local(dir) || !list(entries) || !entries.length || !entries.every(local)) throw Error("Invalid entries for " + dir)
  if ("baseline" in c && !local(c.baseline)) throw Error("Invalid baseline path")
  const thresholds = { ...defaults, ...c.thresholds }
  if (thresholds.hardLines < thresholds.softLines) throw Error("hardLines below softLines")
  return { ...c, thresholds }
}

function measure(sizes, t) {
  const productionLines = sizes.reduce((sum, f) => sum + (f.test ? 0 : f.lines), 0)
  const tiny = productionLines < t.tiny
  const counts = new Map(), findings = []
  for (const { path, lines, test, sections } of sizes) {
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "."
    if (!counts.has(dir)) counts.set(dir, [0, 0])
    counts.get(dir)[Number(test)]++
    if (!test && lines > t.hardLines) findings.push({ rule: "hard-lines", path, count: lines })
    else if (lines > t.softLines) findings.push({ rule: "lines", path, count: lines })
    if (sections >= t.sections) findings.push({ rule: "sections", path, count: sections })
  }
  for (const [path, [prod, tests]] of counts) {
    if (!tiny && prod > t.productionFiles) findings.push({ rule: "production-files", path, count: prod })
    if (tests > t.testFiles) findings.push({ rule: "test-files", path, count: tests })
  }
  return { productionLines, tiny, findings }
}

const key = f => JSON.stringify([f.rule, f.path, f.kind, f.target, f.from, f.to])

function compare(candidates, file) {
  const baseline = file ? read(file) : { version: 1, entries: [] }
  if (!object(baseline) || baseline.version !== 1 || !Array.isArray(baseline.entries))
    throw Error("Invalid baseline")
  const remaining = new Map(), findings = [], known = []
  for (const item of baseline.entries) {
    if (item.rule === "layer" && !list([item.from, item.to])) throw Error("Specify from and to for a layer exception")
    const edge = ["cycle-value", "cycle-type", "layer", "deep"].includes(item.rule)
    const valid = edge ? ["value", "type"].includes(item.kind) && local(item.target) :
      ["production-files", "test-files", "lines", "hard-lines", "sections"].includes(item.rule) &&
      Number.isSafeInteger(item.max) && item.max > 0
    if (!valid || !local(item.path) || typeof item.reason !== "string" || !item.reason.trim() || remaining.has(key(item)))
      throw Error("Invalid or duplicate baseline entry " + key(item))
    remaining.set(key(item), item)
  }
  for (const candidate of candidates) {
    const id = key(candidate), entry = remaining.get(id)
    if (!entry || candidate.count > entry.max) findings.push(candidate)
    else known.push({ ...candidate, reason: entry.reason })
    if (entry && !(candidate.count < entry.max)) remaining.delete(id)
  }
  return { findings, known, stale: [...remaining.values()] }
}

function audit(file) {
  const config = configuration(file)
  const { paths, edges, sizes, skipped, external } = scan(config)
  if (!paths.length) throw Error("No TypeScript sources in scope")
  const { tiny, productionLines, findings } = measure(sizes, config.thresholds)
  const graph = inspect(paths, edges, config)
  return {
    config: {
      path: file ?? null, baseline: config.baseline ?? null,
      layers: Object.keys(config.layers ?? {}).length, entries: Object.keys(config.entries ?? {}).length,
    },
    mode: "rough-ts", files: paths.length, productionLines, tiny, edges: edges.length, external, skipped,
    cycles: graph.cycles, ...compare([...findings, ...graph.findings], config.baseline),
  }
}

function print(report) {
  console.log("Config:", report.config.path ?? "(defaults)", "| layer paths:", report.config.layers,
    "| public boundaries:", report.config.entries, "| baseline:", report.config.baseline ?? "(none)")
  console.log("rough-ts | %d files, %d edges, %d non-relative, %d skipped | %d new, %d known, %d stale",
    report.files, report.edges, report.external, report.skipped.length, report.findings.length, report.known.length, report.stale.length)
  for (const f of [...report.findings, ...report.stale.map(item => ({...item, rule: "stale " + item.rule}))]) {
    const detail = f.target ? " " + f.kind + " -> " + f.target : " " + (f.count ?? f.max)
    console.log([f.severity, f.rule, f.path + (f.line ? ":" + f.line : "") + detail].filter(Boolean).join(" "))
  }
  console.log("Review skipped, external and indirect imports independently. See --json for coverage and components.")
}

try {
  const { values } = parseArgs({ options: { config: { type: "string" }, check: { type: "boolean" }, json: { type: "boolean" } } })
  const report = audit(values.config ?? (existsSync(defaultPath) ? defaultPath : undefined))
  if (values.json) console.log(JSON.stringify(report, null, 2))
  else print(report)
  if (values.check && (report.findings.length || report.stale.length)) process.exitCode = 1
} catch (error) {
  console.error("audit-boundaries:", error.message)
  process.exitCode = 2
}
