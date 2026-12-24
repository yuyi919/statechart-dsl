import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep, win32 } from "node:path"
import { expect, test } from "vite-plus/test"
import { parse } from "yaml"
import { evalStatechartSource, validateStatechartSource } from "../src/browser.js"
import { loadDocuments } from "../src/cli/cli-util.js"
import { builtinTypeArity } from "../src/language/value-types.js"

const root = resolve(import.meta.dirname, "../../../skills/stateclause")
const entries = readdirSync(root, { recursive: true, withFileTypes: true })
const files = entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
const read = (file: string) => readFileSync(file, "utf8")
const main = join(root, "SKILL.md")

function checkReferences(file: string, text: string) {
  // Inline links, images, reference definitions and paths in instructions or commands.
  const links = /(?:\]\(\s*<?|^\s*\[[^\]\n]+\]:\s*<?|(?:href|src)=["'])([^\s)>"']+)/gm
  for (const match of text.matchAll(links)) {
    const target = decodeURIComponent(match[1]!.split(/[?#]/)[0]!).replaceAll("\\", "/")
    if (!target) continue
    const path = resolve(dirname(file), target)
    expect(win32.isAbsolute(target), `${file} -> ${target}`).toBe(false)
    expect(files, `${file} -> ${target}`).toContain(path)
  }
  for (const [up] of text.replaceAll("\\", "/").matchAll(/(?:\.\.\/)+/g)) {
    const path = resolve(dirname(file), up)
    expect(path === root || path.startsWith(root + sep), `${file} -> ${up}`).toBe(true)
  }
}

test("the exported skill can be copied without symlinks or outside references", () => {
  const header = read(main).match(/^---\r?\n([\s\S]*?)^---\r?$/m)
  expect(header?.index).toBe(0)
  expect(parse(header![1]!)).toMatchObject({
    name: "stateclause",
    description: expect.stringMatching(/\.sc/),
  })
  for (const entry of entries) expect(entry.isSymbolicLink(), entry.name).toBe(false)
  for (const file of files) checkReferences(file, read(file))
})

test.each([
  ["SKILL.md", "[manual](../README.md)"],
  ["SKILL.md", "[manual]: %2e%2e/docs/guide.md"],
  ["SKILL.md", "Use `..\\examples\\app.sc`"],
  ["SKILL.md", "[missing](references/missing.md)"],
  ["references/language.md", "Run `statechart-cli check ../../private.sc`"],
])("the isolation check in %s rejects %s", (file, text) => {
  expect(() => checkReferences(join(root, file), text)).toThrow()
})

test("the language reference lists every protected type with its arity", () => {
  const table = read(join(root, "references/language.md"))
  const documented = new Map<string, number>()
  for (const [, arity, names] of table.matchAll(/^\|\s*(\d+)\s*\|\s*`([^`]+)`/gm)) {
    for (const name of names!.split(/\s+/)) documented.set(name, Number(arity))
  }
  expect(documented).toEqual(builtinTypeArity)
})

test("every sc fence in the entry and its references validates in isolation", async () => {
  let count = 0
  for (const file of files.filter((path) => path.endsWith(".md"))) {
    const fence =
      /^[ \t]*(`{3,}|~{3,})[ \t]*(?:sc|statechart|stateclause)\b[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t]*\r?$/gim
    for (const match of read(file).matchAll(fence)) {
      const result = await validateStatechartSource(match[2]!)
      expect(result.diagnostics, `${file} at offset ${match.index}`).toEqual([])
      expect(result.ok).toBe(true)
      count++
    }
  }
  expect(count).toBeGreaterThan(0)
})

const triage = join(root, "examples/triage.sc")

test("all bundled .sc files link with only the documented peak warning", async () => {
  const models = files.filter((file) => file.endsWith(".sc"))
  expect(models.length).toBeGreaterThan(0)
  for (const doc of await loadDocuments(models)) {
    if (relative(triage, doc.uri.fsPath) === "") {
      expect(doc.diagnostics).toMatchObject([
        { severity: 2, code: "max-without-fallback", message: expect.stringContaining("'peak'") },
      ])
    } else expect(doc.diagnostics, doc.uri.fsPath).toEqual([])
  }
})

test("Triage keeps its negative peak and distinguishes a missing sample by the empty trace", async () => {
  const source = read(triage)
  for (const [score, repeat, value, ids] of [
    [80, true, -2, ["peak#0", "peak#1"]],
    [69, true, -5, ["peak#1"]],
    [69, false, 0, []],
  ] as const) {
    const report = await evalStatechartSource(source, {
      context: { limit: 70 },
      event: { type: "REPORT", score, repeat },
    })
    expect(report.ok).toBe(true)
    expect(report.results.peak?.value).toBe(value)
    expect(report.results.peak?.matchedArms.map((arm) => arm.ruleId)).toEqual(ids)
  }
})
