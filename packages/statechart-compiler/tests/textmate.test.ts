import { globSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { AstUtils, EmptyFileSystem } from "langium"
import { loadWASM } from "vscode-textmate/wasm"
import { afterAll, assert, expect, test } from "vite-plus/test"
import { createStatechartServices } from "../src/index.js"
import { isVariantDecl } from "../src/language/generated/ast.js"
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
    ["VariantDecl", "entity.name.type.variant"],
    ["NullValue", "variable.other.constant.ts"],
    ["EventDecl", "variable.other.event"],
    ["FieldDecl", "variable.object.property"],
    ["RecordField", "variable.other.constant.ts"],
    ["FactDecl", "variable.other.constant.ts"],
    ["DelayDecl", "variable.other.constant.ts"],
    ["PredicateDecl", "entity.name.function"],
    ["GuardDecl", "entity.name.function"],
    ["Param", "variable.parameter"],
    ["ChildInput", "variable.parameter"],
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
      let role = roles.get(node.$type)
      if (node.$containerProperty === "refinements") role = "variable.object.property"
      if (isVariantDecl(node) && !node.params.length) role = "variable.other.constant.ts"
      if (!role) continue
      const [leaf] = tokens(node, node.$type === "NullValue" ? "isNull" : "name")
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
    ["0:25:output", "variable.other.constant.ts"],
    ["2:0:Declined", "entity.name.type"],
    ["3:20:Option", "entity.name.type"],
    ["3:27:Item", "entity.name.type"],
    ["3:34:Declined", "entity.name.type"],
    ["5:0:Stage", "entity.name.type.enum"],
    ["6:2:open", "entity.name.type.variant"],
    ["7:2:done", "variable.other.constant.ts"],
    ["10:0:Desk", "entity.name.type.class"],
    ["11:2:output", "keyword.control"],
    ["12:16:output", "variable.parameter"],
    ["13:12:output", "variable.object.property"],
    ["14:41:output", "variable.object.property"],
  ] as const)
    expect(ranges.get(position), position).toBe(role + ".statechart")
})

test("TextMate separates roots, fields, type patterns and value constructors without the LSP", () => {
  const source = `data Stage { Empty Ready(item: Item) }
type Item = { price: number, memo?: string | null }
machine Desk {
  input { seed: Item }
  context { row: Item = input.seed status: Stage = Stage.Empty }
  events { SHOW(item: Item) }
  delays { pause }
  facts { flag = ctx.row.price > 0 blank = ctx.row.memo is null reset = Option.None }
  ruleset open(policy: Item) { _ => policy.price > 0 }
  ruleset priced(event: SHOW, policy: Item) { _ => policy.price > 0 }
  ruleset next -> Stage {
    ctx.status is Stage.Ready(x) if facts.flag => Stage.Ready(x)
    | _ => Stage.Empty
  }
  initial Open
  state Open {
    after pause -> Done
    on SHOW -> match next {
      | Stage.Ready(item: x) => Flow.Pending assign { status = Stage.Ready(event.item) }
      | Stage.Empty => Review(Option.Some(ctx.row)) / emit Saved(input.seed)
    }
  }
}`
  const ranges = tokenize(source)
  function has(marker: string, role: string) {
    const match = marker.replace("^", "")
    const offset = source.indexOf(match)
    assert(offset !== -1 && offset === source.lastIndexOf(match), marker)
    const start = offset + marker.indexOf("^")
    const lines = source.slice(0, start).split("\n")
    const word = source.slice(start).match(/^\w+/)![0]
    const key = `${lines.length - 1}:${lines.at(-1)!.length}:${word}`
    expect(ranges.get(key), marker).toBe(role + ".statechart")
  }
  has("input { ^seed", "variable.parameter")
  has("Ready(^item: Item)", "variable.parameter")
  has("SHOW(^item", "variable.parameter")
  has("ruleset ^open(", "entity.name.function")
  has("open(^policy:", "variable.parameter")
  has("open(policy: ^Item)", "entity.name.type")
  has("event: ^SHOW,", "variable.other.event")
  has("SHOW, ^policy:", "variable.parameter")
  has("SHOW, policy: ^Item)", "entity.name.type")
  has("= ^input.seed", "keyword.control")
  has("= input.^seed", "variable.parameter")
  has("= ^ctx.row.price", "keyword.control")
  has("ctx.^row.price", "variable.object.property")
  has("ctx.row.^price", "variable.other.constant.ts")
  has("if ^facts.flag", "keyword.control")
  has("Ready(x) ^if", "keyword.control")
  has("facts.^flag", "variable.other.constant.ts")
  has("after ^pause", "variable.other.constant.ts")
  has("is Stage.^Ready", "entity.name.type.variant")
  has("=> Stage.^Ready", "entity.name.function")
  has("Stage { ^Empty", "variable.other.constant.ts")
  has("= Stage.^Empty", "variable.other.constant.ts")
  has("| Stage.^Empty", "variable.other.constant.ts")
  has("string | ^null", "variable.other.constant.ts")
  has("is ^null", "variable.other.constant.ts")
  has("Option.^None", "variable.other.constant.ts")
  has("| Stage.^Ready", "entity.name.type.variant")
  has("=> Flow.^Pending", "entity.name.namespace")
  has("assign { ^status", "variable.object.property")
  has("Ready(^event", "keyword.control")
  has("event.^item", "variable.other.constant.ts")
  has("events { ^SHOW", "variable.other.event")
  has("=> ^Review", "entity.name.namespace")
  has("Review(Option.^Some", "entity.name.function")
  has("Some(^ctx", "keyword.control")
  has("emit ^Saved", "variable.other.event")
  has("Saved(^input", "keyword.control")
  has("Saved(input.^seed", "variable.parameter")
})

test("headers split around comments and nested patterns retain their roles", () => {
  const ranges = tokenize(`machine M {
  input /* fields */
  { seed: number }
  context
  { result: Result<number, Denied> = Result.Ok(input.seed) }
  facts { valid = ctx.result is Result.Err(Denied(reason: msg)) }
  ruleset ok -> boolean { _ => facts.valid }
  initial Start
  state Start {
    invoke work: Worker(seed: input.seed) {
      onDone -> match event.output {
        Result.Ok({ price }) => Flow.Next
      }
    }
  }
}`)
  for (const [pos, role] of [
    ["2:4:seed", "variable.parameter"],
    ["4:4:result", "variable.object.property"],
    ["5:43:Denied", "entity.name.type.variant"],
    ["5:58:msg", "variable.other.constant.ts"],
    ["6:10:ok", "entity.name.function"],
    ["6:16:boolean", "entity.name.type"],
    ["9:11:work", "entity.name.type.class"],
    ["9:17:Worker", "entity.name.type.class"],
    ["9:24:seed", "variable.parameter"],
    ["11:20:price", "variable.other.constant.ts"],
  ] as const)
    expect(ranges.get(pos), pos).toBe(role + ".statechart")
})

test("constructor call syntax wins over casing or the spelling of a root", () => {
  const ranges = tokenize(`data input { ready(n: number) }
error denied
newtype score = number
machine M {
  context { x: input = input.ready(0) }
  ruleset value -> score {
    denied() is denied() => score(1)
    | _ => score(2)
  }
}`)
  for (const key of ["4:29:ready", "6:4:denied", "6:28:score", "7:11:score"])
    expect(ranges.get(key), key).toBe("entity.name.function.statechart")
  expect(ranges.get("6:16:denied")).toBe("entity.name.type.variant.statechart")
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
  expect(ranges.get("5:14:complete")).toBe("variable.other.constant.ts.statechart")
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
  expect(ranges.get("1:2:ready")).toBe("entity.name.type.variant.statechart")
  expect(ranges.get("3:11:count")).toBe("variable.other.constant.ts.statechart")
  expect(ranges.get("5:8:Desk")).toBe("entity.name.type.class.statechart")
  expect(
    [...ranges.values()].filter((scope) => scope === "entity.name.type.variant.statechart"),
  ).toHaveLength(1)
})
test("the optional slot selects bare arm heads without reinterpreting ordinary Some calls", () => {
  const source = `machine M {
    events { GO AGAIN Option }
    facts(event: Option<GO>) { valid = true }
    ruleset old(event: Option) { Some(1) => true | _ => false }
    ruleset choose(event: Option<GO | AGAIN>, policy: {min:number}) {
      Some(event) if Some(policy.min) => true
      | Some(_) => false | None => false
    }
    ruleset stillOld { Some(2) => true | _ => false }
  }`
  const tokens = tokenize(source)
  function scope(mark: string, name: string) {
    const pos = source.indexOf(mark.replace("^", "")) + mark.indexOf("^")
    const parts = source.slice(0, pos).split("\n")
    const word = source.slice(pos).match(/^\w+/)?.[0]
    expect(tokens.get(`${parts.length - 1}:${parts.at(-1)!.length}:${word}`), mark).toBe(
      name + ".statechart",
    )
  }
  scope("facts(event: ^Option", "entity.name.type")
  scope("old(event: ^Option", "variable.other.event")
  scope("choose(event: ^Option", "entity.name.type")
  scope("GO | ^AGAIN", "variable.other.event")
  scope(">, ^policy:", "variable.parameter")
  scope("^Some(event)", "entity.name.type.variant")
  scope("Some(^event)", "variable.other.constant.ts")
  scope("| ^Some(_)", "entity.name.type.variant")
  scope("| ^None =>", "variable.other.constant.ts")
  for (const call of ["^Some(1)", "if ^Some(policy", "^Some(2)"])
    scope(call, "entity.name.function")
})
