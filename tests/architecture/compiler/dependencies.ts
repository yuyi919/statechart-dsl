import { isBuiltin } from "node:module"
import { readOwnership } from "../ownership.ts"
import type { ModuleReference } from "../source-imports.ts"

const root = "packages/statechart-compiler/src/"
const policy = readOwnership()

export function importViolation(file: string, reference: ModuleReference): string | undefined {
  const { id, typeOnly, reExport } = reference
  const from = root + file
  const owner = policy.layer(from)
  if (!owner) return "assign the source to a compiler layer"
  const path = id.split(/[?#]/)[0] ?? id
  if (owner === "facade" && (!reExport || !path.startsWith(".")))
    return "the public machine entry only re-exports local contracts"
  if (!path.startsWith(".")) {
    if (owner === "host") return
    if (isBuiltin(path) || /^(langium|vscode-languageserver)\/node(?:\.[cm]?[jt]sx?)?$/.test(path))
      return "keep Node dependencies in host adapters"
    if (["language", "ir", "common"].includes(owner) && path.split("/")[0] === "xstate")
      return "keep XState in the execution targets"
    return
  }
  const to = policy.targetOf(from, path)
  if (!to.startsWith(root)) return "use a public package entry"
  // These five imports inline source into generated modules. No runtime imports.
  if (
    file === "v6/rule-api.ts" &&
    /^runtime\/rule-(arguments|dispatch|option|payload|scalar)\.ts$/.test(to.slice(root.length)) &&
    id.endsWith(".ts?raw")
  )
    return
  return policy.violation(from, to, typeOnly)
}
