import assert from "node:assert/strict"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"
import { Rolldown } from "vite-plus/pack"
import vitePlus from "vite-plus/package.json" with { type: "json" }

const root = import.meta.dirname
const dist = join(root, "dist")
const baselineFile = join(root, "baseline.json")
const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, "utf8")) : null
const versions = {
  node: process.version,
  zlib: process.versions.zlib,
  vitePlus: vitePlus.version,
  rolldown: Rolldown.VERSION,
}

function checkMachine(factory) {
  assert.throws(() => factory({}), /requires actors.query/)
  assert.equal(factory({ actors: { query() {} } }).id, "Lookup")
}

const cases = {
  option: ({ Option }) => assert.equal(Option.Some("ok").value, "ok"),
  result: ({ Result }) => assert.equal(Result.Ok("ok").value, "ok"),
  "rules-lookup": ({ rulesLookup }) => {
    const result = { _adt: "Result", _tag: "Ok", value: { _adt: "Option", _tag: "None" } }
    assert.equal(
      rulesLookup.evalRule_lookup({ context: { result }, event: { type: "CHECK" } }),
      result,
    )
  },
  lookup: ({ implementLookup }) => checkMachine(implementLookup),
  "lookup-effect": ({ implementLookupEffect }) => checkMachine(implementLookupEffect),
}

async function measure(name, check) {
  // Use the existing consumer's workspace dependencies and public package exports.
  const file = name + ".mjs"
  const build = await Rolldown.rolldown({
    input: join(root, "entries", file),
    resolve: { modules: ["node_modules", join(root, "../packages/effect-consumer/node_modules")] },
    platform: "browser",
    transform: { define: { "process.env.NODE_ENV": '"production"' } },
  })
  try {
    const { output } = await build.write({
      dir: dist,
      entryFileNames: file,
      format: "esm",
      minify: true,
    })
    assert.equal(output.length, 1, name + " must produce one standalone JS file")
    assert.deepEqual(output[0].imports, [])
    assert.deepEqual(output[0].dynamicImports, [])
    const path = join(dist, file)
    check(await import(pathToFileURL(path)))
    const js = readFileSync(path)
    return { bytes: js.length, gzip: gzipSync(js, { level: 9 }).length }
  } finally {
    await build.close()
  }
}

const entries = {}
const report = []
for (const [name, check] of Object.entries(cases)) {
  const size = await measure(name, check)
  const before = baseline?.entries[name]
  entries[name] = size
  report.push({
    entry: name,
    bytes: size.bytes,
    "Δ bytes": before ? size.bytes - before.bytes : "new",
    gzip: size.gzip,
    "Δ gzip": before ? size.gzip - before.gzip : "new",
  })
}
writeFileSync(join(dist, "report.json"), JSON.stringify({ versions, entries }, null, 2) + "\n")
console.log(versions)
if (baseline && Object.keys(versions).some((k) => versions[k] !== baseline.versions[k])) {
  console.warn("Tool versions differ from baseline", baseline.versions)
}
console.table(report)
