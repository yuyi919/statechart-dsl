import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { compileModuleIR, createStatechartServices, type Model } from "../src/index.js"
import { emitSource } from "../src/v6/emit.js"
import { emitPackageRules } from "../src/v6/rules.js"

const finite = ["$finite"]
const divide = ["$divisor", "$finite"]
const scalar = ["$finite", "$numericResult"]

function helpers(source: string, declarations = false) {
  const names = [...source.matchAll(/(function )?(\$(?:divisor|finite|numericResult))\b/g)]
    .filter((m) => !declarations || m[1])
    .map((m) => m[2]!)
  return [...new Set(names)].sort()
}

test.each([
  {
    label: "constants, forwarded facts and frozen constructors",
    body: `facts { ready = true again = facts.ready wrapped = Option.Some(facts.ready) }
      ruleset ok -> boolean { _ => facts.again }
      ruleset wrap -> Option<boolean> { _ => facts.wrapped }
      ruleset note -> string { _ => "$divisor($finite($numericResult(" }
      ruleset item -> Option<string> { _ => Option.None }
      output: Result<Option<string>, string>
      initial End final End output Result.Ok(Option.None)`,
    core: [],
    entry: [],
  },
  {
    label: "rule aggregation only",
    body: "ruleset total strategy sum -> number { true => 1 }",
    core: finite,
    entry: [],
  },
  {
    label: "rule division only",
    body: "context { n: number = 1 } ruleset half -> number { _ => ctx.n / 2 }",
    core: divide,
    entry: [],
  },
  {
    label: "addition and a grouped output path",
    body: `events { GO(n: number) }
      context { n: number = 1 } output: number
      initial A state A { on GO -> End assign { n = event.n + 1 } }
      final End output (ctx.n)`,
    core: finite,
    entry: finite,
  },
  {
    label: "division used only by a guard default stays in the core",
    body: `events { GO(n: number) } guards { ok(x: number) { 1 / x > 0 } }
      initial A state A { on GO [guard ok(event.n)] -> End } final End`,
    core: divide,
    entry: [],
  },
  {
    label: "division in a guard",
    body: `events { GO(n: number) } guards { ok(x: number) }
      initial A state A { on GO [guard ok(1 / event.n)] -> End } final End`,
    core: divide,
    entry: divide,
  },
  {
    label: "a dynamic path inside nested output constructors",
    body: `context { s: string = "ok" } output: Result<Option<string>, string>
      initial End final End output Result.Ok(Option.Some(ctx.s))`,
    core: scalar,
    entry: ["$numericResult"],
  },
  {
    label: "scalar binding retained only in a trace",
    body: `events { GO(opt: Option<number>) }
      ruleset ok(event: GO) -> boolean { event.opt is Option.Some(n) => true _ => false }`,
    core: scalar,
    entry: [],
  },
])("only needed numeric helpers for $label", async ({ body, core, entry }) => {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(`machine Probe { ${body} }`, { validation: true })
  expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const ir = compileModuleIR(doc.parseResult.value)
  const shared = emitPackageRules(ir)
  expect.soft(helpers(emitSource(ir), true)).toEqual(core)
  expect.soft(helpers(shared.core, true)).toEqual(core)
  expect.soft(helpers(shared.imports)).toEqual(entry)
  for (const services of [undefined, new Map()]) {
    const code = emitSource(ir, { core: shared.imports, ...(services && { services }) })
    expect(helpers(code, true)).toEqual([])
    expect(helpers(code.replace(shared.imports, ""))).toEqual(entry)
  }
})
