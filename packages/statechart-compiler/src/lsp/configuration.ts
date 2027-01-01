import { URI } from "langium"
import { readHostContract } from "../runtime/contracts/data.js"
import type { HostContract } from "../runtime/contracts/host.js"

export const section = "statechart.hostContracts"

export function folderFor(uri: URI, roots: Iterable<URI>) {
  if (uri.scheme !== "file" || uri.query || uri.fragment) return
  let match: { scopeUri: string; file: string } | undefined
  for (const root of roots) {
    if (root.scheme !== uri.scheme || root.authority !== uri.authority) continue
    const prefix = root.path.endsWith("/") ? root.path : root.path + "/"
    if (!uri.path.startsWith(prefix)) continue
    const file = uri.path.slice(prefix.length)
    if (!match || match.file.length > file.length) match = { scopeUri: root.toString(), file }
  }
  return match
}

export interface FolderContracts {
  files: Map<string, HostContract | string>
  errors: string[]
}

function validFile(file: unknown): file is string {
  return (
    typeof file === "string" &&
    file.endsWith(".sc") &&
    !/[\\:*?\0]/.test(file) &&
    file.split("/").every((part) => part && part !== "." && part !== "..")
  )
}

export function readFolderContracts(value: unknown): FolderContracts {
  const files: FolderContracts["files"] = new Map()
  const errors: string[] = []
  if (value == null) return { files, errors }
  if (!Array.isArray(value)) return { files, errors: [`Expected an array at ${section}.`] }
  for (const [index, entry] of value.entries()) {
    const path = `${section}[${index}]`
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !validFile(entry.file)) {
      errors.push(`Expected a workspace-relative .sc path at ${path}.file.`)
      continue
    }
    const unknown = Object.keys(entry).find((key) => key !== "file" && key !== "contract")
    if (files.has(entry.file)) files.set(entry.file, `Duplicate file at ${path}.file.`)
    else if (unknown !== undefined) files.set(entry.file, `Unknown field ${path}.${unknown}.`)
    else files.set(entry.file, readHostContract(entry.contract, `${path}.contract`))
  }
  return { files, errors }
}
