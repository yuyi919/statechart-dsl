import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"
import ts from "ts-compiler"

// Follow re-exports and shared chunks separately for Node runtime and NodeNext declarations.
export function checkClosure(pkg: string, entry: string, allowXState: boolean) {
  const seen = new Set<string>()
  function visit(path: string) {
    if (seen.has(path)) return
    seen.add(path)
    const source = readFileSync(path, "utf8")
    assert.doesNotMatch(
      source,
      /effect|@example\/services|PaymentGateway|Standby|Audit|NotUsed/i,
      path,
    )
    if (!allowXState) assert.doesNotMatch(source, /xstate/i, path)
    const refs = ts.preProcessFile(source, true, true)
    assert.deepEqual(refs.typeReferenceDirectives, [], path)
    for (const { fileName } of [...refs.importedFiles, ...refs.referencedFiles]) {
      if (allowXState && fileName === "xstate") continue
      assert.ok(fileName.startsWith("."), fileName)
      const file = resolve(dirname(path), fileName)
      assert.ok(file.startsWith(pkg + sep), file)
      visit(path.endsWith(".d.mts") ? file.replace(/\.mjs$/, ".d.mts") : file)
    }
  }
  visit(join(pkg, entry))
  visit(join(pkg, entry.replace(/\.mjs$/, ".d.mts")))
}
