import { lstatSync, readFileSync } from "node:fs"
import { dirname } from "node:path"

export interface Drift {
  kind: "missing" | "modified" | "orphan"
  path: string
}

export function checkDirectory(path: string): boolean {
  if (dirname(path) !== path) checkDirectory(dirname(path))
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error("Expected a real directory: " + path)
  return !!stat
}

export function checkFile(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return undefined
  if (!stat.isFile() || stat.nlink !== 1)
    throw new Error("Expected an unlinked regular file: " + path)
  return stat
}

export function readOutput(path: string) {
  return checkFile(path) ? readFileSync(path) : undefined
}

export function compareOutput(
  path: string,
  current: Buffer | undefined,
  expected: string,
): Drift[] {
  if (current?.equals(Buffer.from(expected))) return []
  return [{ path, kind: current === undefined ? "missing" : "modified" }]
}
