import { Diagnostic } from "vscode-languageserver"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmptyFileSystem, URI } from "langium"
import { NodeFileSystem } from "langium/node"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"

const payment = `machine PaymentFlow {
  input { orderId: OrderId attempts: number }
  output: PaymentResult
  initial done
  final done output PaymentResult.Paid
}`
const shared = "newtype OrderId = string data PaymentResult { Paid Declined }"
function checkout(
  args = "attempts: input.count, orderId: ctx.input",
  branch = "onDone -> done assign { receipt = event.output }",
  extra = "",
) {
  return `machine Checkout {
    context { input: OrderId = OrderId("1") receipt: PaymentResult = PaymentResult.Declined }
    actions { save(value: PaymentResult) }
    actors { primary: string }
    initial active(2)
    state active(count: number) {
      invoke primary: PaymentFlow(${args}) { ${branch} }
      ${extra}
    }
    final done
  }`
}

async function errors(parent: string, child = payment, other = "") {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  for (const [file, source] of [
    ["shared", shared],
    ["child", child],
    ["other", other],
  ] as const) {
    const doc = await parse(source, { documentUri: `file:///a/${file}.sc` })
    expect(doc.parseResult.parserErrors).toEqual([])
  }
  await parse(payment, { documentUri: "file:///b/other.sc" })
  const doc = await parse(parent, { documentUri: "file:///a/parent.sc", validation: true })
  expect(doc.parseResult.parserErrors).toEqual([])
  return doc.diagnostics?.filter((d) => d.severity === 1).map((d) => Diagnostic.getMessageString(d))
}

test("child input is named and local actor names are independent", async () => {
  expect(
    await errors(
      checkout(
        undefined,
        undefined,
        `
    invoke primary { onDone -> done }
    invoke backup: PaymentFlow(orderId: ctx.input, attempts: 2) { onDone -> done / save(event.output) }
    invoke primary: PaymentFlow(attempts: 1, orderId: ctx.input) {}
  `,
      ),
    ),
  ).toEqual([])
  expect(await errors(checkout('orderId: "1", orderId: ctx.input, extra: 1'))).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/not assignable.*OrderId.*child.sc/),
      expect.stringMatching(/Duplicate.*orderId/),
      expect.stringMatching(/Unknown.*extra/),
      expect.stringMatching(/Missing.*attempts/),
    ]),
  )
})

test("child branch values are checked in assignments, calls and targets", async () => {
  for (const branch of [
    "onError -> done assign { receipt = event.error }",
    "onError -> done / save(event.error)",
    "onDone -> done assign { input = event.output }",
    "onDone -> done / save(event.error)",
  ]) {
    expect((await errors(checkout(undefined, branch)))?.join()).toMatch(
      /event\.(error|output).*child.sc/,
    )
  }
  expect(
    (
      await errors(
        checkout(undefined, "onDone -> done / save(event.output)"),
        payment.replace("output: PaymentResult", "").replace("output PaymentResult.Paid", ""),
      )
    )?.join(),
  ).toMatch(/event.output.*child.sc/)
})

test("child names must resolve uniquely in this directory and aliases stay local to the caller", async () => {
  expect(await errors(checkout(), "")).toHaveLength(1)
  expect((await errors(checkout(), ""))?.join()).toMatch(/Unknown child.*PaymentFlow/)
  expect((await errors(checkout(), payment, payment))?.join()).toMatch(/Ambiguous.*PaymentFlow/)
  expect(
    (
      await errors(
        checkout(undefined, undefined, "invoke primary: Other {}"),
        payment,
        "machine Other {}",
      )
    )?.join(),
  ).toMatch(/alias.*primary.*PaymentFlow.*Other/)
})

function invoke(name: string, child: string) {
  return `machine ${name} { initial active state active { invoke worker: ${child} {} } }`
}

test("self and transitive cycles have source paths", async () => {
  expect((await errors(invoke("A", "A"), ""))?.join()).toMatch(/cycle.*A -> A.*parent.sc/i)
  expect((await errors(invoke("A", "B"), invoke("B", "C"), invoke("C", "A")))?.join()).toMatch(
    /cycle.*A -> B -> C -> A.*parent.sc.*child.sc.*other.sc/i,
  )
})

test("editor updates refresh child signatures in a previously loaded parent", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "sc-invoke-"))
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }))
  const { DocumentBuilder, LangiumDocuments } =
    createStatechartServices(NodeFileSystem).shared.workspace
  const parent = URI.file(join(dir, "parent.sc"))
  const child = URI.file(join(dir, "child.sc"))
  writeFileSync(parent.fsPath, invoke("A", "B"))
  writeFileSync(child.fsPath, "machine B {}")
  await DocumentBuilder.update([parent], [])
  const doc = LangiumDocuments.getDocument(parent)!
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  writeFileSync(child.fsPath, "machine B { input { id: string } }")
  await DocumentBuilder.update([child], [])
  expect(doc.diagnostics?.map((d) => Diagnostic.getMessageString(d)).join()).toMatch(
    /Missing.*id.*child.sc/,
  )
  await DocumentBuilder.update([], [child])
  expect(doc.diagnostics?.map((d) => Diagnostic.getMessageString(d)).join()).toMatch(
    /Unknown child/,
  )
})

test("private aliases are resolved in their declaring machine and nominal types remain distinct", async () => {
  const aliased = payment
    .replace("input {", "type Local = number input {")
    .replace("attempts: number", "attempts: Local")
  expect(
    await errors(checkout().replace("context {", "type Local = string context {"), aliased),
  ).toEqual([])
  expect((await errors(checkout('attempts: "abc", orderId: ctx.input'), aliased))?.join()).toMatch(
    /not assignable.*Local.*child.sc/,
  )
  const child = `machine B {
    newtype Token = string
    input { id: Token }
    output: Token
    initial done
    final done output Token("1")
  }`
  const caller = `machine A {
    newtype Token = string
    context { id: Token = Token("1") }
    initial active
    state active { invoke worker: B(id: ctx.id) { onDone -> done assign { id = event.output } } }
    final done
  }`
  expect((await errors(caller, child))?.filter((m) => m.includes("not assignable"))).toHaveLength(2)
})

test("project child-only shared output types and check target arguments", async () => {
  const child = `machine B {
    input { id: string }
    output: Box
    initial done
    final done output Box.Ok("hi")
  }`
  const caller = `machine A {
    initial active
    state active { invoke worker: B(id: "1") { onDone -> show(event.output.value) } }
    state show(value: string)
  }`
  const decl = "data Box { Ok(value: string) }"
  expect(await errors(caller, child, decl)).toEqual([])
  expect(
    (await errors(caller.replace("value: string", "value: number"), child, decl))?.join(),
  ).toMatch(/not assignable.*number.*child.sc/)
})

test("validate referenced input and output signatures without importing unrelated child errors", async () => {
  const caller = invoke("A", "B")
  expect(
    (
      await errors(
        caller,
        "machine B { type Local = Missing output: Local initial done final done output 1 }",
      )
    )?.join(),
  ).toMatch(/child.sc.*Unknown type 'Missing'/)
  expect(
    (
      await errors(
        caller,
        "machine B { output: Box initial done final done output 1 }",
        "type Box = Missing",
      )
    )?.join(),
  ).toMatch(/other.sc.*Unknown type 'Missing'/)
  expect(
    (await errors(caller, "machine B { type unknown = string output: unknown }"))?.join(),
  ).toMatch(/child.sc.*built-in type 'unknown'/)
  expect(await errors(caller, "machine B { type Unused = Missing }")).toEqual([])
  expect(
    await errors(checkout(), payment.replace("input {", "type X = string type X = number input {")),
  ).toEqual([])
})

test("a caller cannot rely on an ambiguous child signature", async () => {
  const caller = checkout()
  for (const [child, message] of [
    [
      payment.replace("attempts: number", "attempts: number attempts: string"),
      /Duplicate input field 'attempts'/,
    ],
    [
      payment
        .replace("attempts: number", "attempts: Count")
        .replace("input {", "type Count = number type Count = string input {"),
      /Duplicate type 'Count'/,
    ],
    [payment.replace("output:", "input { id: string } output:"), /Duplicate input section/],
    [
      payment.replace("output: PaymentResult", "output: PaymentResult output: number"),
      /Duplicate output declaration/,
    ],
  ] as const) {
    const diagnostics = await errors(caller, child)
    expect(diagnostics).toHaveLength(1)
    expect(diagnostics?.[0]).toMatch(/child.sc/)
    expect(diagnostics?.[0]).toMatch(message)
  }
})

test("child completions respect action parameter types even when the parent declares output events", async () => {
  const caller = checkout(undefined, "onDone -> done / save(event.output)").replace(
    "actions { save(value: PaymentResult)",
    "events { E(output: number) } actions { save(value: number)",
  )
  expect((await errors(caller))?.join()).toMatch(/event.output.*not assignable.*number.*child.sc/)
  expect((await errors(caller.replace("onDone", "onError")))?.join()).toMatch(
    /Unknown field 'event.output'.*child.sc/,
  )
})
