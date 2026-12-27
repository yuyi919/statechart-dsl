import * as fs from "node:fs"
import { join } from "node:path"

const source = join(import.meta.dirname, "../skills/stateclause")
const destination = ".agents/skills/stateclause"

function sameContents(from: string, to: string): boolean {
  const entries = fs.readdirSync(from, { withFileTypes: true })
  if (entries.length !== fs.readdirSync(to).length) return false
  return entries.every((entry) => {
    const src = join(from, entry.name)
    const dest = join(to, entry.name)
    const current = fs.lstatSync(dest, { throwIfNoEntry: false })
    if (entry.isDirectory()) return current?.isDirectory() && sameContents(src, dest)
    return current?.isFile() && fs.readFileSync(src).equals(fs.readFileSync(dest))
  })
}

export function installSkill(): string {
  if (!fs.existsSync(join(source, "SKILL.md"))) {
    throw new Error("Bundled StateClause skill is missing. Reinstall @stateclause/compiler.")
  }
  for (const path of [".agents", ".agents/skills", destination]) {
    const stat = fs.lstatSync(path, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) throw new Error(`Expected a real directory at ${path}`)
  }

  if (fs.existsSync(destination)) {
    if (sameContents(source, destination))
      return `StateClause skill already installed in ${destination}`
    throw new Error(
      `${destination} has different content. Move it aside and retry to keep your changes.`,
    )
  }

  // Make the skill discoverable only after its references and examples are in place.
  fs.mkdirSync(".agents/skills", { recursive: true })
  const temp = fs.mkdtempSync(".agents/skills/.stateclause-")
  try {
    fs.cpSync(source, temp, { recursive: true })
    fs.renameSync(temp, destination)
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true })
    throw error
  }
  return `Installed StateClause skill in ${destination}`
}
