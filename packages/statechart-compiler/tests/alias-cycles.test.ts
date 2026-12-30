import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"
import { loadLiveRules, validateStatechartSource } from "../src/browser.js"
import { compileDualFixture } from "./dual-fixture.js"

const code = "type-alias-cycle"

test.each([
  "type A = A",
  "type A = ((B)) type B = A",
  "type A = B type B = C type C = A",
  "type A = { next: A } | (A | null)",
  "type A = Readonly<B> type B = A",
  "type A = Awaited<Promise<A>>",
  "type A = Awaited<PromiseLike<A>>",
  "type A = Promise<Awaited<A>>",
  "type A = Awaited<(Promise<PromiseLike<A>> | null)>",
  "type A = Awaited<Promise<B>> type B = A",
  "type B = PromiseLike<A> type A = Awaited<B>",
  "type A = Awaited<B> type B = C type C = Promise<A>",
  "type A = Record<A, string>",
  "machine M { type Local = Other type Other = Local }",
])("rejects unguarded references, not every caller, in %s", async (source) => {
  const report = await validateStatechartSource(source)
  expect(report.ok).toBe(false)
  expect(report.diagnostics).toHaveLength(1)
  expect(report.diagnostics[0]).toMatchObject({ severity: "error", code })
  expect(report.diagnostics[0]!.message).toContain(" -> ")
})

test.each([
  "Partial<A>",
  "Required<A>",
  "Readonly<A>",
  "NonNullable<A>",
  "Awaited<A>",
  'Pick<A, "key">',
  'Omit<A, "key">',
  "Exclude<A, null>",
  "Extract<A, string>",
  "Pick<{ key: string }, A>",
  "Omit<{ key: string }, A>",
  "Exclude<string, A>",
  "Extract<string, A>",
])("does not treat a utility argument as a payload in %s", async (rhs) => {
  const { diagnostics } = await validateStatechartSource("type A = " + rhs)
  expect(diagnostics).toEqual([expect.objectContaining({ severity: "error", code })])
})

test("an independent recursive promise is legal until explicitly unwrapped", async () => {
  const future = "type Future = Promise<Future>"
  const { diagnostics } = await validateStatechartSource(future + "\ntype Flat = Awaited<Future>")
  expect(diagnostics).toEqual([
    expect.objectContaining({
      code,
      line: 2,
      column: 21,
      message: expect.stringContaining("Awaited"),
    }),
  ])
  const intrinsic = await validateStatechartSource(
    "type Consumer = Awaited<A>\ntype A = Awaited<Promise<A>>",
  )
  expect(intrinsic.diagnostics).toEqual([expect.objectContaining({ code, line: 2 })])
})

test("CLI, browser, live rules and LSP locate the reference, not the alias name", async ({
  onTestFinished,
}) => {
  const source = "type Token = (Token)\nmachine M { ruleset ok { _ => true } }"
  const doc = await parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(
    source,
    { validation: true },
  )
  const issue = doc.diagnostics?.find((d) => d.code === code)
  expect(issue).toMatchObject({
    severity: 1,
    range: { start: { line: 0, character: 14 }, end: { line: 0, character: 19 } },
  })
  const browser = await validateStatechartSource(source)
  const live = await loadLiveRules(source)
  expect(live.ok).toBe(false)
  expect(live.diagnostics).toEqual(browser.diagnostics)
  const dir = mkdtempSync(join(tmpdir(), "sc-alias-"))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const model = join(dir, "model.sc")
  writeFileSync(model, source)
  const cli = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "../dist/cli/main.mjs"), "validate", model, "--json"],
    { encoding: "utf8" },
  )
  expect(cli.status, cli.stderr).toBe(1)
  expect(JSON.parse(cli.stdout).files[0].diagnostics).toEqual(browser.diagnostics)
  expect(browser.diagnostics).toEqual([
    expect.objectContaining({
      code,
      severity: "error",
      line: 1,
      column: 15,
      endColumn: 20,
      message: issue!.message,
    }),
  ])
})

test.each([
  ["B", "A"],
  ["Awaited<B>", "PromiseLike<A>"],
  ["B", "PromiseLike<Awaited<A>>"],
])(
  "same-directory cycles via %s and %s affect only consumers until an unsaved repair",
  async (lhs, rhs) => {
    const { Statechart, shared } = createStatechartServices(EmptyFileSystem)
    const parse = parseHelper<Model>(Statechart)
    const add = (file: string, text: string) =>
      parse(text, { documentUri: "file:///aliases/" + file + ".sc", validation: true })
    const a = await add("a", "type A = " + lhs)
    const b = await add("b", "type B = " + rhs)
    const use = await add("use", "machine Use { actions { take(value: A) } }")
    const unrelated = await add("else", "machine Unrelated {}")
    const shadow = await add("local", "machine Local { type B = string type X = B }")
    const self = await add("self", "machine Self { type A = A }")
    shared.workspace.TextDocuments.set(
      TextDocument.create(b.uri.toString(), "statechart", 1, "type B = " + rhs),
    )
    await shared.workspace.DocumentBuilder.update([b.uri], [])
    for (const [doc, text] of [
      [a, "B"],
      [b, "A"],
      [use, "A"],
      [self, "A"],
    ] as const) {
      const issues = doc.diagnostics!.filter((d) => d.code === code)
      expect(issues, doc.uri.toString()).toHaveLength(1)
      expect(doc.textDocument.getText(issues[0]!.range)).toBe(text)
    }
    expect(use.diagnostics![0]!.relatedInformation?.[0]?.location.uri).toMatch(/(a|b)\.sc$/)
    expect(shadow.diagnostics).toEqual([])
    expect(unrelated.diagnostics).toEqual([])
    shared.workspace.TextDocuments.set(
      TextDocument.create(b.uri.toString(), "statechart", 2, "type B = { next?: A }"),
    )
    await shared.workspace.DocumentBuilder.update([b.uri], [])
    for (const doc of [a, b, use, shadow]) expect(doc.diagnostics).toEqual([])
    expect(self.diagnostics?.map((d) => d.code)).toEqual([code])
  },
)

test("private aliases with identical spellings have independent cycles", async () => {
  const report = await validateStatechartSource(`machine One { type A = A }
machine Two { type A = { next?: A } }
machine Three { type A = B type B = A }`)
  expect(report.diagnostics.map((d) => [d.code, d.line])).toEqual([
    [code, 1],
    [code, 3],
  ])
})

test("a private alias in a called signature reports at the child invocation", async () => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  await parse("machine Child { type Local = Local output: Local }", {
    documentUri: "file:///signatures/child.sc",
  })
  const doc = await parse("machine Parent { initial A state A { invoke job: Child() {} } }", {
    documentUri: "file:///signatures/main.sc",
    validation: true,
  })
  const [err] = doc.diagnostics!.filter((d) => d.code === code)
  expect(err?.message).toMatch(/child signature.*child.sc/)
  expect(doc.textDocument.getText(err!.range)).toContain("invoke job")
})

test("partial ASTs, unknown and duplicate declarations do not manufacture cycles", async () => {
  for (const source of [
    "type A = (",
    "type A = Missing",
    "type A = A type A = string",
    "type A = A<number>",
    "type A = { next?: A",
  ]) {
    const report = await validateStatechartSource(source)
    expect(report.ok).toBe(false)
    expect(report.diagnostics.map((d) => d.code)).not.toContain(code)
    expect(report.diagnostics.map((d) => d.message).join()).not.toMatch(
      /validation failed|Cannot read/i,
    )
  }
})

const recursive = `type Node = { next?: Node, children: Nodes }
type Nodes = (Node | Nodes)[]
type Forest = Array<Forest>
type Registry = Map<string, Registry>
type Members = Set<Members>
type Future = Promise<Future>
type Deferred = PromiseLike<Deferred>
type MaybeFuture = Awaited<Partial<Future>>
type NoThen = Awaited<Omit<Future, "then">>
type Selected = Awaited<Pick<Future, "catch">>
type Layer = { next?: Settled }
type Settled = Awaited<PromiseLike<Layer>>
newtype Key = Keys
type Keys = Key
type Info = Readonly<{ next?: Info }>
type Link = Chain
data Chain { End Next(tail: Link) }
type Tree = Option<Tree>
type Outcome = Result<string, Outcome>
type Index = Record<string, Index>
type Nested = Option<Record<string, Nested>>
type Table = Record<string, Option<Table>>
type Wrapped = Readonly<Option<Wrapped>>
type SparseTree = Partial<Option<SparseTree>>
type Excluded = Exclude<Option<Excluded> | null, null>
type Extracted = Extract<Option<Extracted> | number, object>
type Defined = NonNullable<Option<Defined> | null>
type Branch = Record<string, Branch> | number
type Mutual = Option<Back>
type Back = Mutual
type Regular = Option<string>
machine Walk {
  type Private = Result<Private, string>
  events { GO(root: Node, tree: Tree, index: Index) }
  initial Start
  state Start { on GO -> End }
  final End
}`

test("strict consumers of both targets retain recursive shapes and reject bad payloads", async ({
  onTestFinished,
}) => {
  expect((await validateStatechartSource(recursive)).diagnostics).toEqual([])
  const dest = await compileDualFixture(
    recursive,
    onTestFinished,
    `
import { Chain, Option, Result, type Node, type Tree, type Outcome, type Link, type Index, type Mutual } from "./src/index.js"
import type { Tree as EffectTree } from "./src/effect.js"
import type { SparseTree, Excluded, Extracted, Defined, Branch, Settled } from "./src/index.js"
import type { Branch as EffectBranch, Defined as EffectDefined } from "./src/effect.js"
const node: Node = { children: [{ children: [] }, []] }
const link: Link = Chain.Next(Chain.End)
const tree: Tree = Option.Some(Option.None)
const same: EffectTree = tree
const result: Outcome = Result.Err(Result.Ok("done"))
// @ts-expect-error Err needs another Outcome, not just its success payload
const notAnOutcome: Outcome = Result.Err("bad")
const index: Index = { nested: {} }
const mutual: Mutual = Option.Some(Option.None)
// @ts-expect-error a recursive payload is still an Option
const bad: Tree = Option.Some("oops")
// @ts-expect-error dictionary recursion is not any
const badKey: Index = { nested: false }
const recursive: Settled = { next: {} }
const sparse: SparseTree = Option.Some({})
const excluded: Excluded = Option.Some(Option.None)
const extracted: Extracted = Option.Some(Option.None)
const defined: Defined = Option.Some(Option.None)
const definedEffect: EffectDefined = defined
const branch: Branch = { nested: { leaf: 0 } }
const effectBranch: EffectBranch = branch
// @ts-expect-error Partial does not remove the recursive payload contract
const invalidSparse: SparseTree = Option.Some(1)
// @ts-expect-error Exclude removes null
const invalidExcluded: Excluded = null
// @ts-expect-error Extract keeps only the object branches
const invalidExtracted: Extracted = 1
// @ts-expect-error NonNullable removes null at every level
const invalidDefined: EffectDefined = Option.Some(null)
// @ts-expect-error the dictionary still requires Branch values
const invalidBranch: EffectBranch = { nested: { leaf: false } }
`,
  )
  expect(readFileSync(join(dest, "src/core.ts"), "utf8")).toContain("type Regular = Option<string>")
}, 60000)
