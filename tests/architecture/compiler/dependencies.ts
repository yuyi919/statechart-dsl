import { isBuiltin } from "node:module"
import { posix } from "node:path"
import type { ModuleReference } from "../source-imports.ts"

// The in-process replay engine currently lives next to the Node transport.
const replay = new Set([
  "mcp/simulate",
  "mcp/simulation",
  "mcp/simulation-input",
  "mcp/simulation-machine",
])

function layer(path: string) {
  if (replay.has(path)) return "replay"
  if (path === "runtime/machine-api") return "facade"
  if (path === "language/main" || path === "version" || path === "index") return "host"
  switch (path.split("/")[0]) {
    case "mcp":
    case "cli":
      return "host"
    case "language":
      return "language"
    case "ir":
      return "ir"
    case "runtime":
      return "runtime"
    case "v6":
      return "v6"
    case "browser":
      return "browser"
    default:
      return "common"
  }
}

// Allowed cross-layer imports. The host composes the inner layers.
type Layer = ReturnType<typeof layer>
const dependencies: Record<Exclude<Layer, "host">, readonly Layer[]> = {
  common: [],
  language: ["common"],
  ir: ["common", "language"],
  runtime: ["common", "language", "ir"],
  v6: ["common", "language", "ir"],
  replay: ["common", "language", "ir", "runtime"],
  facade: ["runtime"],
  browser: ["common", "language", "ir", "runtime", "facade"],
}

function isExistingBridge(
  from: string,
  to: string,
  { id, typeOnly, reExport }: ModuleReference,
): boolean {
  if (from === "language/numeric" && to === "ir/model") return typeOnly
  if (from === "ir/error-guards" && to === "runtime/rule-payload") return typeOnly
  if (from === "runtime/machine-api" && to === "mcp/simulate") return reExport && typeOnly
  if (from === "runtime/machine-api" && to === "mcp/simulation") return reExport
  if (from === "runtime/machine-core" && to === "v6/state") return true
  return (
    from === "v6/rule-api" &&
    /^runtime\/rule-(arguments|dispatch|option|payload|scalar)$/.test(to) &&
    id.endsWith(".ts?raw")
  )
}

function modulePath(path: string): string {
  return path.replace(/\.[cm]?[jt]sx?$/, "")
}

export function importViolation(file: string, reference: ModuleReference): string | undefined {
  const { id } = reference
  const from = modulePath(file)
  const owner = layer(from)
  if (owner === "host") return
  const path = id.split(/[?#]/)[0] ?? id
  if (
    isBuiltin(path) ||
    ["langium/node", "vscode-languageserver/node"].includes(modulePath(path))
  ) {
    return "keep Node dependencies in host adapters"
  }
  if (!path.startsWith(".")) {
    if (["language", "ir", "common"].includes(owner) && path.split("/")[0] === "xstate")
      return "keep XState in the execution targets"
    return
  }
  const to = modulePath(posix.join(posix.dirname(from), path))
  const target = layer(to)
  if (owner === target || dependencies[owner].includes(target)) return
  if (isExistingBridge(from, to, reference)) return
  return owner + " cannot import " + target + " — use the inner contract or inject the adapter"
}
