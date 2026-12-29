import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Rolldown } from "vite-plus/pack"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileMachineToXState, generateImplStub } from "../src/cli/generator.js"
import { writePackage } from "../src/cli/write-package.js"
import { compileModuleIR } from "../src/ir/lower.js"

async function fixture(cleanup: (fn: () => void) => void, source: string) {
  const root = mkdtempSync(join(import.meta.dirname, ".shake-"))
  cleanup(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, "gate.sc")
  writeFileSync(file, source)
  const [doc] = await loadDocuments([file])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1).map((d) => d.message)).toEqual([])
  return { root, model: doc!.parseResult.value }
}

async function bundle(root: string, consumer: string) {
  const input = join(root, "consumer.ts")
  writeFileSync(input, consumer)
  const build = await Rolldown.rolldown({ input, external: ["xstate", "@xstate/effect", "effect"] })
  try {
    const { output } = await build.generate({ format: "esm" })
    return output[0].code
  } finally {
    await build.close()
  }
}

test("single-machine output drops unused factories, actor stubs and nested default constructors", async ({
  onTestFinished,
}) => {
  const { root, model } = await fixture(
    onTestFinished,
    `
    newtype Keep = string
    newtype UnusedId = number
    machine Gate {
      context { key: Keep = Keep("key") id: UnusedId = UnusedId(2) }
      actors { load: number }
      initial Idle
      state Idle { invoke load {} }
    }`,
  )
  const machine = model.machines[0]!
  const source = compileMachineToXState(machine, model)
  const stub = generateImplStub(machine)
  expect(source).toContain("UnusedId(2)")
  expect(stub).toContain("Implement actors.load")
  writeFileSync(join(root, "gate.machine.ts"), source)
  writeFileSync(join(root, "gate.impl.ts"), stub)
  const code = await bundle(
    root,
    'import "./gate.impl.ts"; export { Keep } from "./gate.machine.ts"',
  )
  expect(code).toMatch(/export \{ Keep \}/)
  expect(code).not.toMatch(
    /UnusedId|implementGate|gateImplementations|Implement actors\.load|createMachine\(|fromPromise/,
  )
})

const moduleSource = `newtype Keep = string
  newtype UnusedId = number
  error UnusedError(reason: string)
  machine Policy {
    context { divisor: number = 1 }
    ruleset choose -> Option<UnusedId> { _ => Option.Some(UnusedId(1 / ctx.divisor)) }
  }
  machine Gate {
    events { GO }
    actions { record(label: string) }
    initial Idle
    state Idle { on GO -> Done / record("UnusedId(2)") }
    final Done
  }
  machine Parent {
    initial Running
    state Running { invoke job: Gate {} }
  }`

test("v6 keeps only the requested export across standalone and shared entry points", async ({
  onTestFinished,
}) => {
  const { root, model } = await fixture(onTestFinished, moduleSource)
  const ir = compileModuleIR(model)
  writePackage(ir, join(root, "pure"), "pure")
  writePackage(ir, join(root, "dual"), "dual", root)
  for (const entry of ["pure/src/index", "dual/src/index", "dual/src/effect", "dual/src/rules"]) {
    const code = await bundle(root, `export { Keep } from "./${entry}.ts"`)
    expect(code, entry).toContain("Keep")
    expect(code, entry).not.toMatch(/Expected a finite number|Division by zero/)
    expect(code, entry).not.toMatch(/RuleInputError|globalThis\.TypeError/)
    expect(code, entry).not.toMatch(/UnusedId|UnusedError|Option|WeakSet|xstate\.after|rulesPolicy/)
  }
})

test("only public optional domains pull the Option decoder into standalone rules", async ({
  onTestFinished,
}) => {
  for (const domain of ["GO", "Option<GO>", "Option<INTERNAL>"]) {
    const { root, model } = await fixture(
      onTestFinished,
      `machine Desk {
        events { GO(n: number) }
        internalEvents { INTERNAL(n: number) }
        ruleset plain(event: GO) { _ => event.n }
        ruleset read(event: ${domain}) {
          ${domain === "GO" ? "_ => event.n" : "Some({ n }) => n | Some(_) => 0 | None => 1"}
        }
      }`,
    )
    const source = compileMachineToXState(model.machines[0]!, model)
    writeFileSync(join(root, "desk.ts"), source)
    const rules = await bundle(root, 'export { rulesDesk } from "./desk.ts"')
    expect(rules, domain).toContain("evalRule_plain")
    expect(rules.includes("Expected an explicit Option"), domain).toBe(domain === "Option<GO>")
    if (domain === "GO") expect(rules).not.toMatch(/Option\.Some|Option\.None|\$optionFrame/)
  }
})

test("guard defaults are private to their machine and do not pull in unused rules", async ({
  onTestFinished,
}) => {
  const { root, model } = await fixture(
    onTestFinished,
    `
    newtype Keep = string
    machine Desk {
      events { GO(n: number) }
      guards { check(n: number) { positive(1 / n) } }
      predicate positive(n: number) { n > 0 }
      ruleset unrelated -> string { _ => "unused-rule-result" }
      initial Idle state Idle { on GO [guard check(event.n)] -> Done } final Done
    }`,
  )
  const ir = compileModuleIR(model)
  writePackage(ir, join(root, "pure"), "pure")
  writePackage(ir, join(root, "dual"), "dual", root)
  for (const entry of ["pure/src/index", "dual/src/index", "dual/src/effect", "dual/src/rules"]) {
    const keep = await bundle(root, `export { Keep } from "./${entry}.ts"`)
    expect(keep, entry).not.toMatch(
      /Division by zero|guards\.check|unused-rule-result|implementDesk|RuleInputError/,
    )
    const rules = await bundle(root, `export { rulesDesk } from "./${entry}.ts"`)
    expect(rules, entry).toContain("unused-rule-result")
    expect(rules, entry).not.toMatch(/Division by zero|guards\.check|implementDesk/)
    if (entry.endsWith("/rules")) continue
    const factory = entry.endsWith("/effect") ? "implementDeskEffect" : "implementDesk"
    const machine = await bundle(root, `export { ${factory} } from "./${entry}.ts"`)
    expect(machine, entry).toContain("Division by zero")
    expect(machine, entry).not.toMatch(/unused-rule-result|RuleInputError|evalRule_unrelated/)
  }
})

test("bundled machines still validate bindings, register children and enqueue actions", async ({
  onTestFinished,
}) => {
  const { root, model } = await fixture(onTestFinished, moduleSource)
  writePackage(compileModuleIR(model), join(root, "pkg"), "pkg")
  const code = await bundle(
    root,
    `
    import { createActor } from "xstate"
    import { implementGate, implementParent, rulesPolicy } from "./pkg/src/index.ts"
    import assert from "node:assert/strict"
    assert.throws(() => implementGate({}), /requires actions.record/)
    const seen = []
    const gate = implementGate({ actions: { record(label) { seen.push(label) } } })
    implementParent({ children: { job: gate } })
    assert.throws(() => implementParent({ children: { job: { id: "Gate" } } }), /bound by implementGate/)
    const actor = createActor(gate).start()
    actor.send({ type: "GO" })
    actor.stop()
    // A discarded result may still throw while computing constructor arguments.
    assert.throws(() => {
      rulesPolicy.evalRule_choose({ context: { divisor: 0 } })
    }, /Division by zero/)
    const some = rulesPolicy.evalRule_choose({ context: { divisor: 1 } })
    console.log(JSON.stringify([seen, some.value.value]))
  `,
  )
  const output = join(root, "consumer.mjs")
  writeFileSync(output, code)
  expect(JSON.parse(execFileSync(process.execPath, [output], { encoding: "utf8" }))).toEqual([
    ["UnusedId(2)"],
    1,
  ])
})
