import { globSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { AstUtils, EmptyFileSystem } from "langium"
import { loadWASM } from "vscode-textmate/wasm"
import { afterAll, assert, expect, test } from "vite-plus/test"
import { createStatechartServices } from "../src/index.js"
import { tokens } from "../src/language/symbol-links.js"

const root = resolve(import.meta.dirname, "../../..")
const grammarPath = resolve(import.meta.dirname, "../syntaxes/statechart.tmLanguage.json")
const wasm = createRequire(import.meta.url).resolve(
  "vscode-textmate/release/wasm/vscode-textmate.wasm",
)
const tm = await loadWASM(readFileSync(wasm))
const registry = new tm.Registry({
  loadGrammar: async (scope) =>
    scope === "source.statechart"
      ? tm.parseRawGrammar(readFileSync(grammarPath, "utf8"), grammarPath)
      : null,
})
const grammar = await registry.loadGrammar("source.statechart")
afterAll(() => {
  grammar?.dispose()
  registry.dispose()
})

function tokenize(source: string) {
  assert(grammar)
  let stack = tm.INITIAL
  const ranges = new Map<string, string>()
  for (const [line, text] of source.split(/\r?\n/).entries()) {
    const { tokens, ruleStack } = grammar.tokenizeLine(text, stack)
    stack = ruleStack
    for (const token of tokens) {
      const word = text.slice(token.startIndex, token.endIndex)
      ranges.set(`${line}:${token.startIndex}:${word}`, token.scopes.at(-1)!)
    }
  }
  return ranges
}

test("TextMate colors names across the example corpus independently of semantic tokens", () => {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const roles = new Map([
    ["Machine", "entity.name.type.class"],
    ["TypeAliasDecl", "entity.name.type.alias"],
    ["NewtypeDecl", "entity.name.type.alias"],
    ["ErrorDecl", "entity.name.type"],
    ["DataDecl", "entity.name.type.enum"],
    ["VariantDecl", "variable.other.enummember"],
    ["FieldDecl", "variable.object.property"],
    ["RecordField", "variable.object.property"],
    ["Param", "variable.object.property"],
    ["Assignment", "variable.object.property"],
  ])
  const files = globSync(["examples/models/**/*.sc", "skills/stateclause/examples/**/*.sc"], {
    cwd: root,
  })
  expect(files.length).toBeGreaterThan(0)
  for (const file of files) {
    const source = readFileSync(resolve(root, file), "utf8")
    const { value, parserErrors } = Statechart.parser.LangiumParser.parse(source)
    expect(parserErrors, file).toEqual([])
    const ranges = tokenize(source)
    for (const node of AstUtils.streamAllContents(value)) {
      const role = roles.get(node.$type)
      if (!role) continue
      const [leaf] = tokens(node, "name")
      assert(leaf)
      const { line, character } = leaf.range.start
      const key = `${line}:${character}:${leaf.text}`
      expect(ranges.get(key), file + ":" + key).toBe(role + ".statechart")
    }
  }
})

test("split declarations and field labels keep their scopes across trivia", () => {
  const ranges = tokenize(`type /* note */ Item = { output: string }
error
Declined
type Reply = Result<Option<Item>, Declined>
data // phase
Stage {
  open(count: number)
  done
}
machine /* sample */
Desk {
  output: Reply
  events { SHOW(output: Stage) }
  context { output: string = "" }
  state A { on SHOW assign { /* reset */ output = "" } }
}`)
  for (const [position, role] of [
    ["0:16:Item", "entity.name.type.alias"],
    ["0:25:output", "variable.object.property"],
    ["2:0:Declined", "entity.name.type"],
    ["3:20:Option", "entity.name.type"],
    ["3:27:Item", "entity.name.type"],
    ["3:34:Declined", "entity.name.type"],
    ["5:0:Stage", "entity.name.type.enum"],
    ["6:2:open", "variable.other.enummember"],
    ["7:2:done", "variable.other.enummember"],
    ["10:0:Desk", "entity.name.type.class"],
    ["11:2:output", "keyword.control"],
    ["12:16:output", "variable.object.property"],
    ["13:12:output", "variable.object.property"],
    ["14:41:output", "variable.object.property"],
  ] as const)
    expect(ranges.get(position), position).toBe(role + ".statechart")
})

test("a partial payload cannot eat the next machine or leak declaration colors into actions", () => {
  const ranges = tokenize(`data Broken { unfinished(x: number
machine Next {
  actions { error log }
  context { error: string = "" }
}
data Status { complete }`)
  expect(ranges.get("1:8:Next")).toBe("entity.name.type.class.statechart")
  expect(ranges.get("2:18:log")).not.toBe("entity.name.type.statechart")
  expect(ranges.get("3:12:error")).toBe("variable.object.property.statechart")
  expect(ranges.get("5:14:complete")).toBe("variable.other.enummember.statechart")
})

test("nested payloads, strings and comments do not leak variant scopes", () => {
  const ranges = tokenize(`data stage {
  ready(payload: { nested: Option<(number | null)[]>, label?: "data Fake { Wrong }" })
  // Ghost
  /* No */ count
}
machine Desk {
  context { tag: stage = stage.count }
}`)
  expect(ranges.get("0:5:stage")).toBe("entity.name.type.enum.statechart")
  expect(ranges.get("1:2:ready")).toBe("variable.other.enummember.statechart")
  expect(ranges.get("3:11:count")).toBe("variable.other.enummember.statechart")
  expect(ranges.get("5:8:Desk")).toBe("entity.name.type.class.statechart")
  expect(
    [...ranges.values()].filter((scope) => scope === "variable.other.enummember.statechart"),
  ).toHaveLength(2)
})
