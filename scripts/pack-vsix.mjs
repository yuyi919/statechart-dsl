import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"

const extension = resolve(import.meta.dirname, "../apps/vscode")
const read = (file) => readFileSync(join(extension, file), "utf8")

function vsce(command, ...args) {
  return execFileSync(
    process.env.npm_execpath ?? "pnpm",
    ["exec", "vsce", command, "--no-dependencies", ...args],
    {
      cwd: extension,
      encoding: "utf8",
      stdio: ["ignore", command === "ls" ? "pipe" : "inherit", "inherit"],
    },
  )
}

export function packVsix(development = false) {
  const manifest = read("package.json")
  const { name, version, private: isPrivate, license } = JSON.parse(manifest)
  assert.equal(isPrivate, true)
  assert.equal(license, "MIT")
  assert.equal(read("LICENSE.txt"), read("../../LICENSE"))

  const expected = [
    "package.json",
    "README.md",
    "LICENSE.txt",
    "language-configuration.json",
    "dist/extension.cjs",
    "dist/server.mjs",
    "dist/statechart.tmLanguage.json",
  ]
  if (existsSync(join(extension, "CHANGELOG.md"))) expected.push("CHANGELOG.md")
  const files = vsce("ls").trim().replaceAll("\\", "/").split(/\r?\n/)
  assert.deepEqual(files.sort(), expected.sort(), "Unexpected vsce ls file list")
  console.log(files.join("\n"))

  let id = name
  if (development) {
    const sha = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], {
      cwd: extension,
      encoding: "utf8",
    }).trim()
    id = `${name}-${version}-dev.${sha}`
  }
  const file = join(extension, id + ".vsix")
  vsce("package", "--out", file)
  assert.equal(read("package.json"), manifest, "VSIX packaging changed the extension manifest")
  return { id, file }
}

if (import.meta.main) packVsix()
