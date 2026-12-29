import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"
import { compileMachineIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"
import { emitPackageRules } from "../src/v6/rules.js"

async function model(source: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source)
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  const ast = doc.parseResult.value
  return compileMachineIR(ast.machines[0]!, ast)
}

function probe(code: string, cleanup: (fn: () => void) => void) {
  const stage = mkdtempSync(join(import.meta.dirname, ".route-"))
  cleanup(() => rmSync(stage, { recursive: true, force: true }))
  const file = join(stage, "probe.mts")
  writeFileSync(file, code + "\nexport { $configProbe }")
  return createRequire(import.meta.url)(file).$configProbe
}

test("simple rule tests and empty declarations need no generated scaffolding", async () => {
  const ir = await model(`error Timeout
    data Mark { Ready Busy(label: string) }
    machine Probe {
      events { GO ADD(n: number) }
      context { option: Option<string> = Option.None mark: Mark = Mark.Ready }
      ruleset score(event: GO | ADD) strategy count -> number {
        | ctx.option is Option.None and ctx.mark is Mark.Ready
        | ctx.option is Option.Some(_) or event.n is number
      }
      initial Start
      state Start { on GO -> Done on ADD -> Done }
      final Done
    }`)
  const shared = emitPackageRules(ir)
  for (const code of [emitSource(ir), shared.core]) {
    expect(code).not.toMatch(/_tag: "\w+",\s*}/)
    expect(code).not.toMatch(/globalThis\.Omit<\s*\$Trace</)
    expect(code).toContain('$new$Option.isNone($field(context, "option"))')
    expect(code).toContain('$new$Mark.isReady($field(context, "mark"))')
    expect(code).toContain('typeof $field(event, "n") === "number"')
  }
  for (const code of [shared.core, emitSource(ir, { core: shared.imports })]) {
    expect(code).toContain('{ type: "GO" }')
    expect(code).toContain('{ type: "ADD" } & { n: number }')
    expect(code).not.toContain('{ type: "GO" } & {}')
  }
})

// The adapter produces a plain completion event. Call the generated callback
// directly to make reads of its output observable, including declined branches.
test("a pre-guard runs before selection and all successful arm reads share the output", async ({
  onTestFinished,
}) => {
  const ir = await model(`machine Probe {
    type Reply = Option<{ output: number }>
    context { saved: Reply = Option.None }
    actors { load: Reply }
    guards { enabled }
    initial Wait(3)
    state Wait(limit: number) {
      invoke load {
        onDone [guard enabled] -> match event.output {
          | _ where event.output is Option.Some(event) where event.output < input.limit => Low
          | Option.Some(row) => High(row.output) assign { saved = event.output }
          | Option.None => Skip
        }
        onDone -> Skip
      }
    }
    final Low
    state High(n: number)
    final Skip
  }`)
  const config = probe(emitSource(ir), onTestFinished)
  let reads = 0
  const result = { _adt: "Option", _tag: "Some", value: { output: 4 } }
  const event = {
    type: "done",
    get output() {
      reads++
      return result
    },
  }
  function run(enabled: boolean, limit: number) {
    const { states, context } = config({ guards: { enabled: () => enabled } })
    return states.Wait.invoke[0].onDone({ context: context(), input: { limit }, event })
  }
  expect(run(false, 3)).toEqual({ target: "#Probe.Skip" })
  expect(reads).toBe(0)
  expect(run(true, 3)).toEqual({
    target: "#Probe.High",
    input: { n: 4 },
    context: { saved: result },
  })
  expect(reads).toBe(1)
  expect(run(true, 5)).toEqual({ target: "#Probe.Low" })
  expect(reads).toBe(2)
})

test("a standalone choice reuses the selected context path and loads nested pattern helpers", async ({
  onTestFinished,
}) => {
  const ir = await model(`machine Probe {
    input { flags: { ready: boolean } }
    context {
      flags: { ready: boolean } = input.flags
      value: Option<Option<number>> = Option.Some(Option.Some(3))
    }
    initial Route
    choice Route {
      match ctx.flags.ready {
        | true where ctx.flags.ready and (ctx.value is Option.Some(Option.Some(n)) where n > 2) => Good
        | _ => Bad
      }
    }
    final Good
    final Bad
  }`)
  const standalone = emitSource(ir)
  const config = probe(standalone, onTestFinished)({})
  let reads = 0
  const flags = {
    get ready() {
      reads++
      return true
    },
  }
  const context = config.context({ input: { flags } })
  expect(config.states.Route.choice({ context, event: { type: "init" } })).toEqual({
    target: "#Probe.Good",
  })
  expect(reads).toBe(1)
  expect(standalone).not.toContain("computeFacts")
  const { core, imports } = emitPackageRules(ir)
  for (const helper of ["$field", "$patternReads", "$matchTag"]) {
    expect(core).toContain("function " + helper)
    expect(imports).toContain(helper)
  }
})
