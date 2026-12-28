import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"
import { createStatechartServices, type Model } from "../src/index.js"

async function errors(source: string) {
  const { diagnostics } = await validateStatechartSource(source)
  return diagnostics.filter((d) => d.severity === "error").map((d) => d.message)
}

const actor = `type Reply = Result<number, string>
machine Query {
  actors { load: Promise<Reply> fails unknown }
  guards { ready(reply: Reply) }
  actions { audit(n: number) show(reply: Reply) }
  context { last: number | null = null }
  facts { enabled = true }
  initial Run(1)
  state Run(minimum: number) {
    invoke load {
      onDone [guard ready(event.output)] -> match event.output {
        | Result.Ok(n) where n >= input.minimum and (event.output is Result.Ok(inner) where inner == n)
          => Accepted(n) assign { last = n } / audit(n), show(event.output)
        | Result.Ok(n) => Run(n) reenter
        | Result.Err(reason) where reason.length > 0 => Rejected
        | Result.Err(_) => Empty
      }
      onError -> Failed
    }
  }
  state Accepted(amount: number) where { last: number } { after 1s -> Rejected }
  final Rejected final Empty final Failed
}`

test("invoke arms see the awaited success, state input and local bindings and make their targets reachable", async () => {
  expect((await validateStatechartSource(actor)).diagnostics).toEqual([])
  const snapshot = actor
    .replace("audit(n)", "audit(ctx.last)")
    .replace("audit(n: number)", "audit(n: number | null)")
  expect((await validateStatechartSource(snapshot)).diagnostics).toEqual([
    expect.objectContaining({
      severity: "warning",
      message: expect.stringMatching(/ctx.last.*old.*event.output/),
    }),
  ])
})

test.each([
  ["onDone [guard ready(event.output)]", "onError", /onError.*onDone/],
  ["match event.output", "match event.output.value", /selector.*event.output/i],
  ["match event.output", "match ctx.last", /selector.*event.output/i],
  ["match event.output", "match load", /selector.*event.output/i],
  ["Result.Ok(n) where", 'Result.Ok("bad") where', /cannot match/],
  ["| Result.Err(_) => Empty", "", /Non-exhaustive match.*event.output.*Result.Err/],
  ["where reason.length", "where n", /unavailable value 'n'/],
  ["where reason.length", "where event.error", /event.error/],
  ["where reason.length", "where reason.bad", /reason.bad/],
  ["where reason.length", "where facts.enabled", /facts.enabled/],
  ["inner == n)", "inner == n) or inner > 0", /binding 'inner'.*'and' or 'or'/],
  ["Accepted(n)", "Accepted(inner)", /unavailable value 'inner'/],
  ["Accepted(n)", "Accepted(event.output)", /event.output.*not assignable/],
  ["last = n", "last = null", /requires where/],
  ["last = n", "last = event.output", /event.output.*not assignable/],
  ["audit(n)", "audit(event.output)", /event.output.*not assignable/],
  ["Run(n) reenter", "Run(n)", /already active/],
] as const)("checks invoke match replacing %s with %s", async (from, to, message) => {
  expect(await errors(actor.replace(from, to))).toContainEqual(expect.stringMatching(message))
})

test("a record binding stays local with no built-in ADTs or nominal errors", async () => {
  const source = `machine M {
  actors { load: { n: number } }
  guards { enabled valid(x: number) }
  actions { use(x: number) }
  initial A
  state A {
    invoke load {
      onDone [guard enabled] -> match event.output { { n } where n > 0 => B _ => B }
      onDone [guard valid(n)] -> B / use(n)
      onError -> B / use(n)
    }
  }
  final B
}`
  expect(await errors(source)).toEqual(
    Array(3).fill(expect.stringMatching(/unavailable value 'n'/)),
  )
})

test("the pre-guard cannot read an arm binding even for a plain success type", async () => {
  const source = `machine M {
    actors { load: Promise<{ n: number }> }
    guards { valid(value: number) }
    initial A
    state A { invoke load { onDone [guard valid(n)] -> match event.output { { n } => B } } }
    final B
  }`
  expect(await errors(source)).toEqual([expect.stringMatching(/unavailable value 'n'/)])
  expect(await errors(source.replace("valid(n)", "valid(event.output.n)"))).toEqual([])
})

test("container completion cannot match invoke results", async () => {
  const source =
    "machine M { initial A state A { final F onDone -> match event.output { _ => B } } final B }"
  const messages = await errors(source)
  expect(messages.length).toBeGreaterThan(0)
  expect(messages.join()).not.toMatch(/exception|TypeError|failed to validate/i)
})

test("a sibling child must expose the selected output and determines its payload type", async () => {
  const caller = `machine Parent {
    initial A
    state A { invoke job: Child { onDone -> match event.output {
      Option.Some(n) where n > 0 => B(n)
      _ => C
    } } }
    state B(n: number) { after 1s -> C }
    final C
  }`
  async function diagnostics(output: string, result: string) {
    const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
    await parse(`machine Child { ${output} initial Done final Done ${result} }`, {
      documentUri: "file:///a/child.sc",
    })
    const doc = await parse(caller, { documentUri: "file:///a/main.sc", validation: true })
    expect(doc.parseResult.parserErrors).toEqual([])
    return doc.diagnostics?.map((d) => d.message)
  }
  expect(await diagnostics("output: Option<number>", "output Option.None")).toEqual([])
  expect(await diagnostics("output: Option<string>", "output Option.None")).toEqual([
    expect.stringMatching(/cannot compare.*string.*number.*child.sc/),
    expect.stringMatching(/'n'.*not assignable.*number.*child.sc/),
  ])
  expect(await diagnostics("", "")).toEqual([expect.stringMatching(/event.output.*child.sc/)])
})

function route(kind: "event" | "choice" | "invoke", arms: string) {
  const head = {
    event: "state A { on GO -> match decide",
    choice: "choice A { match decide",
    invoke: "state A { invoke load { onDone -> match event.output",
  }[kind]
  return `machine M {
    events { GO(limit: number) }
    actions { log }
    actors { load: Promise<boolean> }
    context { active: boolean = true }
    facts { enabled = ctx.active }
    ruleset decide -> boolean { _ => facts.enabled }
    initial A
    ${head} { ${arms} } } ${kind === "invoke" ? "}" : ""}
    final B
  }`
}

test.each(["event", "choice", "invoke"] as const)(
  "%s proves coverage from unconditional patterns only",
  async (kind) => {
    const check = (arms: string) => errors(route(kind, arms))
    expect(await check("_ where false => B true where true => B true => B false => B")).toEqual([])
    for (const pattern of ["true", "_"]) {
      expect(await check(`${pattern} where true => B false => B`)).toEqual([
        expect.stringMatching(/Non-exhaustive.*true/),
      ])
    }
    expect(await check("true => B true where true => B false => B")).toEqual([
      expect.stringMatching(/Duplicate/),
    ])
    expect(await check("_ => B true where true => B")).toEqual([
      expect.stringMatching(/Unreachable/),
    ])
    expect(await check("true => B false => B _ where true => B")).toEqual([
      expect.stringMatching(/Unreachable/),
    ])
  },
)

test("only ruleset selectors supply facts and choice still rejects actions and reentry", async () => {
  const arms = "_ where facts.enabled => B _ => B"
  expect(
    await errors(
      route("event", arms.replace("facts.enabled", "facts.enabled and event.limit > 0")),
    ),
  ).toEqual([])
  const choice = route("choice", arms)
  expect(await errors(choice)).toEqual([])
  expect(await errors(choice.replace("match decide", "match ctx.active"))).toEqual([
    expect.stringMatching(/facts.enabled/),
  ])
  expect(await errors(choice.replace("=> B", "=> B / log"))).toEqual([
    expect.stringMatching(/Choice.*actions/),
  ])
  expect((await errors(choice.replace("=> B", "=> B reenter"))).length).toBeGreaterThan(0)
})

test("LSP proposes match only on invoke success and completes the whole event.output path", async () => {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const parse = parseHelper<Model>(Statechart)
  let module = 0
  async function complete(marked: string, child?: string) {
    const source = `${child ?? ""} machine M {
      actors { load: number }
      initial A
      state A { invoke ${child ? "job: Child" : "load"} { ${marked} } }
      final B
    }`
    const offset = source.indexOf("^")
    const doc = await parse(source.replace("^", ""), {
      documentUri: `file:///completion-${++module}/model.sc`,
    })
    const completion = await Statechart.lsp.CompletionProvider!.getCompletion(doc, {
      textDocument: { uri: doc.uri.toString() },
      position: doc.textDocument.positionAt(offset),
    })
    for (const item of completion!.items) {
      if (item.label !== "event.output") continue
      assert(item.textEdit && "range" in item.textEdit)
      const result = TextDocument.applyEdits(doc.textDocument, [item.textEdit])
      expect(result).toContain("match event.output ")
    }
    return completion!.items.map((item) => item.label)
  }
  expect(await complete("onDone -> ^B")).toContain("match")
  expect(await complete("onError -> ^B")).not.toContain("match")
  expect(await complete("onDone -> ^B", "machine Child { initial F final F }")).not.toContain(
    "match",
  )
  expect(
    await complete("onDone -> ^B", "machine Child { output: number initial F final F output 1 }"),
  ).toContain("match")
  expect(await complete("onDone -> match ^")).toEqual(["event.output"])
  expect(await complete("onDone -> match ev^")).toEqual(["event.output"])
  expect(await complete("onDone -> match event.^")).toEqual(["event.output"])
  expect(await complete("onDone -> match event.o^ { _ => B }")).toEqual(["event.output"])
  expect(await complete("onDone -> match event.output { _ ^=> B }")).toContain("where")
  expect(await complete("onDone -> match event.output { _ => ^B }")).toContain("B")
})

test("the LSP rename includes the arm condition and ignores a shadowing is binding", async () => {
  const source = `error Timeout
  machine M {
    actors { load: Option<number> }
    initial A
    state A { invoke load { onDone -> match event.output {
      Option.Some(Timeout) where Timeout > 0 and (event.output is Option.Some(Timeout) where Timeout > 1) => B
      _ => B
    } } }
    final B
  }`
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const doc = await parseHelper<Model>(Statechart)(source, { validation: true })
  expect(doc.diagnostics?.map((d) => [d.code, d.severity])).toEqual([
    ["ambiguous-error-binding", 2],
    ["ambiguous-error-binding", 2],
  ])
  const diagnostic = doc.diagnostics![0]!
  const fixes = await Statechart.lsp.CodeActionProvider!.getCodeActions(doc, {
    textDocument: { uri: doc.uri.toString() },
    range: diagnostic.range,
    context: { diagnostics: [diagnostic] },
  })
  const fix = fixes?.[0]
  assert(fix && "edit" in fix)
  const change = fix.edit!.documentChanges![0]!
  assert("edits" in change)
  const edits = change.edits.map((edit) => {
    assert("newText" in edit)
    return edit
  })
  const fixed = TextDocument.applyEdits(doc.textDocument, edits)
  expect(fixed).toBe(
    source.replace("Some(Timeout) where Timeout", "Some(boundTimeout) where boundTimeout"),
  )
  expect(await errors(fixed)).toEqual([])
})

test.each(["event", "choice", "invoke"] as const)(
  "%s resolves shadowing bindings in the condition and branch effect only",
  async (kind) => {
    const source = route(
      kind,
      `
      Option.Some(event) where event.n > 0 => B assign { n = event.n }
      Option.Some(input) where input.n > 0 => B assign { n = input.n }
      Option.Some(ctx) where ctx.n > 0 => B assign { n = ctx.n }
      _ => B
    `,
    )
      .replace("active: boolean", "n: number = 0 active: boolean")
      .replace("load: Promise<boolean>", "load: Promise<Option<{ n: number }>>")
      .replace(
        "decide -> boolean { _ => facts.enabled }",
        "decide -> Option<{ n: number }> { _ => Option.None }",
      )
    expect((await validateStatechartSource(source)).diagnostics).toEqual([])
    expect(await errors(source.replace("_ => B", "_ where event.n > 0 => B _ => B"))).toEqual([
      expect.stringMatching(/Unknown field 'event.n'/),
    ])
  },
)

test("invalid selectors are diagnosed on the selector itself", async () => {
  const source = route("invoke", "_ => B").replace("event.output", "event.error")
  const { diagnostics } = await validateStatechartSource(source)
  expect(diagnostics).toHaveLength(1)
  const issue = diagnostics[0]!
  expect(issue.severity).toBe("error")
  const line = source.split("\n")[issue.line - 1]!
  expect(line.slice(issue.column - 1, issue.endColumn - 1)).toBe("event.error")
})

test.each(["match event.", "match event.output { _ where", "match event.output { _ where true =>"])(
  "recovers during invoke routing edits ending at %s",
  async (fragment) => {
    const source = `machine M { actors { load: number } initial A state A { invoke load { onDone -> ${fragment}`
    const messages = await errors(source)
    expect(messages.length).toBeGreaterThan(0)
    expect(messages.join()).not.toMatch(/exception|TypeError|failed to validate/i)
  },
)
