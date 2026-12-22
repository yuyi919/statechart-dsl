import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { compileMachineToXState, createStatechartServices, type Model } from "../src/index.js"

function parse(source: string) {
  return parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(source, {
    validation: true,
  })
}

test("Option preserves the payload and exports only used ADTs", async () => {
  const doc = await parse("machine Main { ruleset pick -> Option<number> { _ => Option.Some(1) } }")
  expect(doc.diagnostics).toEqual([])
  const code = compileMachineToXState(doc.parseResult.value.machines[0]!)
  expect(code).toContain("type Option<T>")
  expect(code).not.toContain("type Result<")
})

async function errors(source: string) {
  const doc = await parse(source)
  expect(doc.parseResult.parserErrors).toEqual([])
  return doc.diagnostics?.filter((d) => d.severity === 1).map((d) => d.message)
}

test.each([
  ["Option", "Option.None", "expects 1 type argument"],
  ["Result<number>", "Result.Ok(1)", "expects 2 type arguments"],
  ["Option<number,string>", "Option.Some(1)", "expects 1 type argument"],
  ["Option<number>", "Some(1)", "Unknown or unavailable"],
  ["Result<number,string>", "Ok(1)", "Unknown or unavailable"],
  ["Option<number>", "Option.None()", "expects 0 argument"],
  ["Option<number>", "Option.Some()", "expects 1 argument"],
  ["Result<number,string>", "Result.Err(1,2)", "expects 1 argument"],
  ["Result<number,string>", "Result.Err(1)", "not assignable"],
  ["Option<Result<string,number>>", "Option.Some(Result.Ok(1))", "not assignable"],
  ["Option<number> | undefined", "null", "not assignable"],
  ["Result<string,number>", '"bare"', "not assignable"],
])("checks %s constructed with %s", async (type, value, message) => {
  expect(await errors(`machine M { ruleset read -> ${type} { _ => ${value} } }`)).toContainEqual(
    expect.stringContaining(message),
  )
})

test("type arguments survive aliases, union binding and nested arrays", async () => {
  const source = `
 type Count = Option<number>
 type Reply = Result<Count,string>
 machine M {
   events { GO(answer: Reply, counts: Count[], item: Option<number> | Option<string>) }
   ruleset next -> string {
     | event.answer is Result.Ok(Option.Some(x)) => x
     | event.answer is Result.Err(e) => e
     | event.item is Option.Some(y) => y
     _ => event.answer.error
   }
   ruleset all -> Option<string>[] { _ => event.counts }
 }`
  expect(await errors(source)).toEqual(
    expect.arrayContaining([
      expect.stringContaining("Value 'x' is not assignable"),
      expect.stringContaining("Value 'y' is not assignable"),
      expect.stringContaining("Unknown field 'event.answer.error'"),
      expect.stringContaining("Value 'event.counts' is not assignable"),
    ]),
  )
})

test("checking context, state arguments, assignments and outputs uses the instantiated type", async () => {
  const source = `
 type Count = Option<number>
 machine M {
   events { GO }
   output: Count
   context { current: Count = Option.Some("initial") }
   initial Idle
   state Idle { on GO -> Ready(Option.Some("state")) assign { current = Option.Some("assign") } }
   state Ready(n: Count) { on GO -> Done }
   final Done output Option.Some("output")
 }`
  expect(await errors(source)).toEqual(
    expect.arrayContaining(
      ["initial", "state", "assign", "output"].map((key) =>
        expect.stringContaining(`Value 'Option.Some("${key}")' is not assignable`),
      ),
    ),
  )
})

test("nested coverage reports incomplete payloads and mismatched bindings", async () => {
  const source = `machine M {
   context { selection: Result<Option<number>, string> = Result.Ok(Option.None) }
   initial Route
   choice Route {
     match ctx.selection {
       | Result.Ok(Option.Some(n)) => Done
       | Result.Err(e) => Failed(e)
     }
   }
   final Done
   state Failed(code:number) {}
 }`
  const diagnostics = await errors(source)
  expect(diagnostics).toContainEqual(expect.stringMatching(/Non-exhaustive.*Result.Ok/))
  expect(diagnostics).toContainEqual(expect.stringContaining("Value 'e' is not assignable"))
})

test.each(["Option", "Result"])(
  "user %s wins and rejects generic references at the use site",
  async (name) => {
    const declaration = `type ${name} = string`
    const legacy = await parse(`${declaration} machine M { context { old: ${name} = "old" } }`)
    expect(legacy.diagnostics).toEqual([])
    const machine = legacy.parseResult.value.machines[0]!
    expect(compileMachineToXState(machine)).not.toContain(`const ${name} =`)
    expect(compileMachineToXState(machine, undefined, "v5")).toContain(`type ${name}`)
    const doc = await parse(`${declaration}\nmachine M { context { value: ${name}<string> } }`)
    expect(doc.diagnostics).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining("conflicts with the built-in"),
        range: expect.objectContaining({ start: { line: 1, character: 29 } }),
      }),
    )
  },
)

test("v5 rejects a transitive reference and points to v6", async () => {
  const doc = await parse(
    "type Answer = Option<string> machine M { context { answer: Answer = Option.None } }",
  )
  expect(doc.diagnostics).toEqual([])
  expect(() => compileMachineToXState(doc.parseResult.value.machines[0]!, undefined, "v5")).toThrow(
    /Option.*--target v6/,
  )
})

test("a machine alias cannot capture a module alias's built-in dependency", async () => {
  const doc = await parse(`
    type A = Option<number>
    machine M { type Option = string events { GO(a: A, b: Option) } }
  `)
  expect(doc.diagnostics).toEqual([])
  const code = compileMachineToXState(doc.parseResult.value.machines[0]!)
  expect(code).toContain("type Option<T>")
  expect(code).toContain("type $M$Option = string")
  expect(code).toContain("b: $M$Option")
})

test.each([
  "A | B",
  "B | A",
  "Record<string, Option<number>>",
  'Pick<A,"x">',
  "Partial<A>",
  'Omit<A,"y">',
  "Required<Partial<A>>",
])("preserves built-in payload checks through %s", async (source) => {
  const issues = await errors(`
      type A = { x: Option<number> }
      type B = { y: string }
      machine M {
        events { GO(v: ${source}) }
        ruleset read -> Option<string> { _ => event.v.x }
        ruleset unsafe -> number { _ => event.v.x.value }
      }
    `)
  expect(issues).toContainEqual(expect.stringContaining("event.v.x'"))
  expect(issues).toContainEqual(expect.stringContaining("Unknown field 'event.v.x.value'"))
})

test.each([
  ["Shape", "Partial<Shape>"],
  ["Shape", 'Pick<Shape,"n">'],
  ["Shape", "Record<string,number>"],
  ["Promise<number>", "PromiseLike<number>"],
  ["Set<number>", "ReadonlySet<number>"],
  ["Map<string,number>", "ReadonlyMap<string,number>"],
  ['Record<"x"|"y",number>', 'Record<"x",number>'],
])("allows %s as %s", async (source, target) => {
  expect(
    await errors(`
    type Shape = { n: number }
    machine M { events { GO(v: ${source}) } ruleset read -> ${target} { _ => event.v } }
  `),
  ).toEqual([])
})

test.each([
  ['Record<"x",number>', 'Record<"x"|"y",number>'],
  ["Record<string,number>", 'Record<"x",number>'],
  ["Record<1,number>", "Record<1|2,number>"],
  ["Record<1,Option<number>>", "Record<number,Option<string>>"],
  ["Shape", "Record<string,Option<string>>"],
  ["Promise<Option<number>>", "Promise<Option<string>>"],
  ["Promise<Option<number>>", "PromiseLike<Option<string>>"],
  ["ReadonlySet<number>", "Set<number>"],
])("rejects %s as %s", async (source, target) => {
  expect(
    await errors(`
    type Shape = { n: Option<number> }
    machine M {
    events { GO(v: ${source}) }
    ruleset read -> ${target} { _ => event.v }
  }`),
  ).toContainEqual(expect.stringContaining("not assignable"))
})

test("match actions check bindings and payload types inside built-in constructors", async () => {
  const diagnostics = await errors(`machine M {
    events { GO }
    actions { log(item: Option<number>) }
    ruleset read -> Option<number> { _ => Option.Some(1) }
    initial A
    state A { on GO -> match read {
      Option.Some(x) => B / log(Option.Some("wrong"))
      Option.None => B / log(Option.Some(missing))
    } }
    final B
  }`)
  expect(diagnostics).toContainEqual(expect.stringContaining("not assignable"))
  expect(diagnostics).toContainEqual(expect.stringContaining("Unbound identifier 'missing'"))
})

test.each(["Option<number>", "Result<number, string>"])(
  "record patterns cannot destructure %s",
  async (type) => {
    expect(
      await errors(`machine M {
      events { GO(v: ${type}) }
      ruleset read -> number { event.v is {value} => value _ => 0 }
      initial A
      state A { on GO -> A }
    }`),
    ).toContain("Record pattern cannot match the selected type.")
  },
)
