import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { EmptyFileSystem, TextDocument, type LangiumDocument } from "langium"
import { expectFormatting, parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { createStatechartServices } from "../src/index.js"

const options = { tabSize: 2, insertSpaces: true }

function editor() {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const parse = parseHelper(Statechart)
  const formatter = Statechart.lsp.Formatter!
  const params = (doc: LangiumDocument) => ({ textDocument: { uri: doc.uri.toString() }, options })
  return { Statechart, parse, formatter, params }
}

test("the VS Code handbook is a formatting fixture, including both comment anchors", async () => {
  const { Statechart, parse, formatter, params } = editor()
  const guide = readFileSync(resolve(import.meta.dirname, "../../../docs/VSCODE.md"), "utf8")
  const section = guide.split("## 格式化")[1]!.split("\n## ")[0]!
  const pair = [...section.matchAll(/```sc\r?\n([\s\S]+?)```/g)].map((m) => m[1]!)
  expect(pair).toHaveLength(2)
  await expectFormatting(Statechart)({
    before: pair[0]!,
    after: pair[1]!,
    options,
    disposeAfterCheck: true,
  })
  const doc = await parse(pair[1]!, { validation: true })
  expect(doc.diagnostics).toEqual([])
  expect(await formatter.formatDocument(doc, params(doc))).toEqual([])
})

const latest = `type Policy={min:number,memo?:string,}
machine Batch{
events{ADD(n:number)   RETRY(n:number)}
context{x:number=0 stage:string|null=null}
predicate positive(n:number){n>0}guards{ok(n:number){positive(n) and ctx.x<n}}
facts(event:Option < ADD |RETRY >){ready=event is Option.Some({n}) if n>=0}
ruleset list(event:Option<ADD| RETRY>,p:Policy)strategy collect->number [ ]{Some({n})if facts.ready and n>p.min=>n| Some(_)=>0|None=>-1}
ruleset valid(event:ADD|RETRY){positive(event.n)=>true _=>false}
ruleset open(policy:Policy){_=>policy.min}
ruleset seen(event:Option<ADD>)strategy count{Some(e) if e.n>0|None}
initial tags state tags{tags "go","/*still text*/" on ADD|RETRY[guard ok(event.n) and !toBe(ctx.x,1) and ruleset valid(event)]->Next assign{stage="ok",x=-ctx.x- -1} }
state Next where{stage:string}{after 1s->tags}}`

const formatted = `type Policy = { min: number, memo?: string, }
machine Batch {
  events {
    ADD(n: number)
    RETRY(n: number)
  }
  context {
    x: number = 0
    stage: string | null = null
  }
  predicate positive(n: number) { n > 0 }
  guards {
    ok(n: number) { positive(n) and ctx.x < n }
  }
  facts(event: Option<ADD | RETRY>) {
    ready = event is Option.Some({ n }) if n >= 0
  }
  ruleset list(event: Option<ADD | RETRY>, p: Policy) strategy collect -> number[] {
    Some({ n }) if facts.ready and n > p.min => n
    | Some(_) => 0
    | None => -1
  }
  ruleset valid(event: ADD | RETRY) {
    positive(event.n) => true
    _ => false
  }
  ruleset open(policy: Policy) {
    _ => policy.min
  }
  ruleset seen(event: Option<ADD>) strategy count {
    Some(e) if e.n > 0
    | None
  }
  initial tags
  state tags {
    tags "go", "/*still text*/"
    on ADD | RETRY [guard ok(event.n) and !toBe(ctx.x, 1) and ruleset valid(event)] -> Next assign { stage = "ok", x = -ctx.x - -1 }
  }
  state Next where {
    stage: string
  } {
    after 1s -> tags
  }
}`

test("typed inputs, comparisons, defaults, tags as a name and guards are formatted by role", async () => {
  const { parse, formatter, params } = editor()
  for (const source of [latest, formatted]) {
    const doc = await parse(source, {
      validation: true,
      documentUri: source === latest ? "file:///before/a.sc" : "file:///after/a.sc",
    })
    expect(doc.diagnostics?.map((d) => d.message)).toEqual([])
    const edits = await formatter.formatDocument(doc, params(doc))
    if (source === formatted) expect(edits).toEqual([])
    expect(TextDocument.applyEdits(doc.textDocument, edits)).toBe(formatted)
  }
})

test("tabs, CRLF, comment bodies and strings survive on both sides of a block boundary", async () => {
  const { parse, formatter } = editor()
  const crlf = (s: string) => s.replaceAll("\n", "\r\n")
  const note = "/* ⚓ { /\n  *  }    \n\t // keep \n  */"
  const before = crlf(`  // lead
   machine   M{  // on open
    ${note}
 context {title:string='📦 // }  /*'  // keep${"   "}
 }/*0*/



ruleset r{true=>1 /*A*/ _ =>0}   // tail
 } // end

`)
  const after = crlf(`// lead
machine M { // on open
\t${note}
\tcontext {
\t\ttitle: string = '📦 // }  /*' // keep${"   "}
\t} /*0*/

\truleset r {
\t\ttrue => 1 /*A*/ _ => 0
\t} // tail
} // end
`)
  for (const text of [before, after]) {
    const doc = await parse(text)
    expect(doc.parseResult.parserErrors).toEqual([])
    const edits = await formatter.formatDocument(doc, {
      textDocument: { uri: doc.uri.toString() },
      options: { tabSize: 4, insertSpaces: false },
    })
    if (text === after) expect(edits).toEqual([])
    expect(TextDocument.applyEdits(doc.textDocument, edits)).toBe(after)
  }
})

test("manual breaks in expressions, argument lists, and guard groups keep their indentation", async () => {
  const { Statechart } = editor()
  await expectFormatting(Statechart)({
    before: `machine M{events{GO}guards{ok}actions{log(n:number)}
  facts{ok= true and (
   false or true
 )}
 initial A state A{on GO[
  guard ok
 ]->A
 /log(
 1 + 2
 )}}`,
    after: `machine M {
  events {
    GO
  }
  guards {
    ok
  }
  actions {
    log(n: number)
  }
  facts {
    ok = true and (
      false or true
    )
  }
  initial A
  state A {
    on GO [
      guard ok
    ] -> A
      / log(
        1 + 2
      )
  }
}`,
    options,
  })
})

test("a selection uses the outer indentation but does not edit the rest of the document", async () => {
  const { parse, formatter, params } = editor()
  const source = "machine  M {\n  events{ GO   CANCEL}\n  state   S\n}"
  const doc = await parse(source)
  const range = {
    start: doc.textDocument.positionAt(source.indexOf("events")),
    end: doc.textDocument.positionAt(source.indexOf("}") + 1),
  }
  const edits = await formatter.formatDocumentRange(doc, { ...params(doc), range })
  const updated = TextDocument.applyEdits(doc.textDocument, edits)
  expect(updated).toBe("machine  M {\n  events {\n    GO\n    CANCEL\n  }\n  state   S\n}")
  const again = await parse(updated)
  expect(
    await formatter.formatDocumentRange(again, {
      ...params(again),
      range: { start: range.start, end: again.textDocument.positionAt(updated.indexOf("}") + 1) },
    }),
  ).toEqual([])
})

test.each([
  ["\n", "      "],
  ["\r\n", ""],
])(
  "formatting from column zero corrects just the selected line's indent (%j, %j)",
  async (eol, indent) => {
    const { parse, formatter, params } = editor()
    const source = (prefix: string) =>
      ["machine  M {   ", prefix + "state A", "state   B", "}"].join(eol)
    for (const prefix of [indent, "  "]) {
      const doc = await parse(source(prefix))
      const range = {
        start: { line: 1, character: 0 },
        end: { line: 1, character: prefix.length + "state A".length },
      }
      const edits = await formatter.formatDocumentRange(doc, { ...params(doc), range })
      expect(TextDocument.applyEdits(doc.textDocument, edits)).toBe(source("  "))
      if (prefix === "  ") expect(edits).toEqual([])
      else
        expect(edits).toEqual([
          {
            range: { start: range.start, end: { line: 1, character: prefix.length } },
            newText: "  ",
          },
        ])
      const partial = { ...range, start: { line: 1, character: 1 } }
      expect(await formatter.formatDocumentRange(doc, { ...params(doc), range: partial })).toEqual(
        [],
      )
    }
  },
)

test("a wrapped header and a field named tags do not indent the following body twice", async () => {
  const { Statechart } = editor()
  await expectFormatting(Statechart)({
    before: `machine M{actors{run(x:number,tags:number):number}initial A state A{invoke run(1,
2){onDone->End onError->End}}final End}`,
    after: `machine M {
  actors {
    run(x: number, tags: number): number
  }
  initial A
  state A {
    invoke run(1,
      2) {
      onDone -> End
      onError -> End
    }
  }
  final End
}`,
    options,
  })
})

test("respect a BOM and final-newline request without rewriting a trailing comment", async () => {
  const { parse, formatter, params } = editor()
  const source = "\uFEFF   machine  Empty{ } // note   "
  const expected = "\uFEFFmachine Empty {} // note   \n"
  for (const input of [source, expected]) {
    const doc = await parse(input)
    const edits = await formatter.formatDocument(doc, {
      ...params(doc),
      options: { ...options, insertFinalNewline: true },
    })
    expect(TextDocument.applyEdits(doc.textDocument, edits)).toBe(expected)
    if (input === expected) expect(edits).toEqual([])
  }
})

test.each(["", "   ", "// only", "/* {\n  🐾 \n } */\n"])(
  "empty and comment-only files stay intact: %s",
  async (source) => {
    const { parse, formatter, params } = editor()
    const doc = await parse(source)
    expect(await formatter.formatDocument(doc, params(doc))).toEqual([])
  },
)

test.each([
  "machine  M {",
  "machine  M { @ }",
  "machine  M { ruleset price(event: Option<GO>) { Some({ x }) if } }",
  "machine  M { events { GO } ruleset r(event: Option<GO>) strategy count { Some(_) None } }",
  "machine  M { guards { enabled(n: number) { n > } } }",
  "machine  M { state S { on GO -> match next { _ => } } }",
  "machine  M { events { X } } /* unfinished",
])("no document or range edits during recovery in %s", async (source) => {
  const { parse, formatter, params } = editor()
  const doc = await parse("type  T=number\n" + source)
  expect(doc.parseResult.lexerErrors.length + doc.parseResult.parserErrors.length).toBeGreaterThan(
    0,
  )
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 14 } }
  expect(await formatter.formatDocument(doc, params(doc))).toEqual([])
  expect(await formatter.formatDocumentRange(doc, { ...params(doc), range })).toEqual([])
})
