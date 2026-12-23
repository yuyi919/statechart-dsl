import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { compileMachineToXState, createStatechartServices, type Model } from "../src/index.js"

async function checkConsumer(source: string, consumer: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source, { validation: true })
  expect(doc.diagnostics?.filter((d) => d.severity === 1).map((d) => d.message)).toEqual([])
  const model = doc.parseResult.value
  const code = compileMachineToXState(model.machines[0]!, model)
  const stage = mkdtempSync(join(import.meta.dirname, ".consumer-"))
  try {
    writeFileSync(join(stage, "generated.mts"), code)
    writeFileSync(join(stage, "consumer.mts"), consumer)
    execFileSync(
      process.execPath,
      [
        join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
        "--ignoreConfig",
        "--strict",
        "--noEmit",
        "--types",
        "node",
        "--module",
        "NodeNext",
        "--target",
        "ES2024",
        "consumer.mts",
      ],
      { cwd: stage, stdio: "inherit" },
    )
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

test("Option preserves union payloads in arrays and rule results without exporting Result", async () => {
  await checkConsumer(
    `type Matches = Option<string | number>[]
machine Lookup {
  input { matches: Matches }
  context { matches: Matches = input.matches }
  ruleset find -> Option<string> { _ => Option.Some("") }
  initial Idle
  state Idle {}
}`,
    `import { Option, rulesLookup, type Matches } from "./generated.mjs"
// @ts-expect-error Result is unused
import { Result } from "./generated.mjs"

const hits: Matches = [Option.None, Option.Some(0), { _adt: "Option", _tag: "Some", value: "" }]
// @ts-expect-error boolean is outside the declared union
const invalid: Matches = [Option.Some(false)]
// @ts-expect-error None has no payload
Option.None.value
// @ts-expect-error Some needs an argument
Option.Some()

declare const found: ReturnType<typeof rulesLookup.evalRule_find>
const result: Option<string> = found
// @ts-expect-error None is possible
found.value
if (found._tag === "Some") {
  const text: string = found.value
  // @ts-expect-error payload is a string
  const count: number = found.value
}`,
  )
}, 20000)

test("Result preserves nested Options and branded errors through Promise and output", async () => {
  await checkConsumer(
    `newtype Code = string
type Answer = Result<Option<number>, Code>
machine Query {
  actors { lookup: Promise<Result<Option<number>, Code>> }
  events { FINISH }
  context { answer: Answer = Result.Ok(Option.None) }
  output: Answer
  initial Loading
  state Loading {
    invoke lookup {
      onDone -> Ready(event.output)
      onError -> Failed
    }
  }
  state Ready(answer: Answer) { on FINISH -> Done assign { answer = input.answer } }
  final Done output ctx.answer
  final Failed output Result.Err(Code("failed"))
}`,
    `import type { OutputFrom } from "xstate"
import { Code, Option, Result, implementQuery, type Answer } from "./generated.mjs"

const ok: Answer = { _adt: "Result", _tag: "Ok", value: Option.Some(1) }
const err: Answer = { _adt: "Result", _tag: "Err", error: Code("offline") }
const machine = implementQuery({ actors: { async lookup() { return Result.Ok(Option.Some(1)) } } })
// @ts-expect-error lookup must return an Option<number> inside Ok
implementQuery({ actors: { async lookup() { return Result.Ok(Option.Some("1")) } } })
// @ts-expect-error a structural copy lacks the private Code brand
const forged: Answer = Result.Err({ _tag: "Code", value: "offline" } as const)
// @ts-expect-error no implicit Some
const bare: Answer = Result.Ok(1)

declare const answer: OutputFrom<typeof machine>
// @ts-expect-error Ok has no error
answer.error
// @ts-expect-error Err has no value
answer.value
if (answer._tag === "Err") {
  const code: Code = answer.error
  // @ts-expect-error Code is nominal
  const text: string = answer.error
} else if (answer.value._tag === "Some") {
  const count: number = answer.value.value
  // @ts-expect-error nested payload is a number
  const text: string = answer.value.value
}`,
  )
}, 20000)

test("renamed data Outcome keeps its own fields and brand without exporting Option", async () => {
  await checkConsumer(
    `newtype Key = string
data Outcome { Ok(id: Key) Failed }
machine Sample {
  context { item: Outcome = Outcome.Failed }
  ruleset decide -> Outcome { _ => Outcome.Ok(Key("x")) }
  initial Idle
  state Idle {}
}`,
    `import { Outcome, Key } from "./generated.mjs"
// @ts-expect-error Option is unused
import { Option } from "./generated.mjs"
// @ts-expect-error Result is unused
import { Result } from "./generated.mjs"

const id: Key = Outcome.Ok(Key("x")).id
const failed: Outcome = Outcome.Failed
// @ts-expect-error no built-in Err on Outcome
Outcome.Err(Key("x"))
// @ts-expect-error the custom data declaration is nominal
const forged: Outcome = { _adt: "Outcome", _tag: "Ok", id }`,
  )
}, 20000)
