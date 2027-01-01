import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { createRequire, isBuiltin } from "node:module"
import { join, relative } from "node:path"
import { runInNewContext } from "node:vm"
import { build } from "vite-plus"
import { ambiguous, checkLsp, checkMcp, checkMigration, routing } from "./smoke-protocols.mjs"

const read = (path) => readFileSync(path, "utf8")
const sharedTypes = read(join(import.meta.dirname, "../examples/models/werewolf/types.sc"))
const wrappedQuery = read(join(import.meta.dirname, "effect-pkg/awaited.sc"))
const manifest = (dir) => JSON.parse(read(join(dir, "package.json")))

// Copy the installed production closure without linking back to the checkout.
// Refuse to flatten conflicting versions into this consumer.
function copyDependencies(source, modules, installed = new Map()) {
  const resolver = createRequire(join(source, "package.json"))
  for (const name of Object.keys(manifest(source).dependencies ?? {})) {
    const paths = resolver.resolve.paths(name)
    const dir = realpathSync(paths.map((path) => join(path, name)).find(existsSync))
    if (installed.has(name)) {
      assert.equal(dir, installed.get(name))
      continue
    }
    installed.set(name, dir)
    cpSync(dir, join(modules, name), { recursive: true })
    copyDependencies(dir, modules, installed)
  }
}

export function stageCompiler(stage) {
  const source = join(import.meta.dirname, "../packages/statechart-compiler")
  const pkg = manifest(source)
  const modules = join(stage, "node_modules")
  const dest = join(modules, pkg.name)
  for (const file of ["package.json", ...pkg.files]) {
    // Changesets creates the changelog during the first version cut.
    if (file === "CHANGELOG.md" && !existsSync(join(source, file))) continue
    cpSync(join(source, file), join(dest, file), { recursive: true })
  }
  // Read YAML with the workspace devDependency, never with an installed runtime dependency.
  const { parse } = createRequire(join(source, "package.json"))("yaml")
  const dist = join(dest, "dist")
  const descriptor = parse(read(join(dist, "statechart.descriptor.yml")))
  const original = parse(read(join(source, "statechart.descriptor.yml")))
  assert.equal(descriptor.examples.length, original.examples.length)
  for (const [index, example] of descriptor.examples.entries()) {
    assert.equal(read(join(dist, example.file)), read(join(source, original.examples[index].file)))
  }
  const { services, languages, documentation, langiumConfig } = descriptor
  const skill = "skills/stateclause"
  assert.ok(documentation.some((doc) => doc.src === `./${skill}/SKILL.md`))
  const originalSkill = join(source, "../..", skill)
  for (const entry of readdirSync(originalSkill, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = join(entry.parentPath, entry.name)
    assert.equal(read(join(dist, skill, relative(originalSkill, file))), read(file))
  }
  for (const file of [
    langiumConfig,
    services.module,
    services.scope_provider,
    ...services.validators.map((v) => v.path),
    ...languages.map((l) => l.grammar),
    ...documentation.map((d) => d.src),
  ])
    assert.ok(read(join(dist, file)).length, file)
  copyDependencies(source, modules)
  return dest
}

export const sample = `machine Sample {
  events { GO(amount: number) }
  predicate high(n: number) { n > 2 }
  ruleset score(event: GO) -> number { | high(event.amount) => 7 | _ => 0 }
  initial idle
  state idle { on GO [toBe(event.amount, 3)] -> idle }
}`
const input = { context: {}, event: { type: "GO", amount: 3 } }

const order = `error PaymentDeclined(reason: string)
machine Order {
  events { CHECK(amount: number) }
  ruleset lookup(event: CHECK) -> Option<number> fails PaymentDeclined {
    | event.amount < 0 => Result.Err(PaymentDeclined("negative"))
    | event.amount > 0 => Result.Ok(Option.Some(event.amount))
    _ => Result.Ok(Option.None)
  }
  initial Idle
  state Idle {
    on CHECK -> match lookup(event) {
      | Result.Err(PaymentDeclined(reason)) => Denied
      | Result.Ok(Option.Some(rate)) => Applied
      | Result.Ok(Option.None) => FullPrice
    }
  }
  final Denied
  final Applied
  final FullPrice
}`
const legacyOrder = order.replace("fails PaymentDeclined", "failure PaymentDeclined")
const rejected = { context: {}, event: { type: "CHECK", amount: -1 } }

function checkOrder(run, cli, stage) {
  writeFileSync(join(stage, "order.sc"), legacyOrder)
  assert.throws(
    () => run([cli, "validate", "order.sc", "--json"]),
    (err) => {
      assert.equal(err.status, 1)
      checkMigration(JSON.parse(err.stdout).files[0])
      return true
    },
  )
  writeFileSync(join(stage, "order.sc"), order)
  run([cli, "generate", "order.sc", "--mermaid"])
  const mermaid = read(join(stage, "generated/order.mmd"))
  for (const [target, pattern] of [
    ["Denied", "Result.Err(PaymentDeclined(reason))"],
    ["Applied", "Result.Ok(Option.Some(rate))"],
    ["FullPrice", "Result.Ok(Option.None)"],
  ]) {
    assert.ok(mermaid.includes(`Idle --> ${target} : CHECK [lookup(event) => ${pattern}]`), mermaid)
  }
  const report = JSON.parse(
    run([cli, "eval", "order.sc", "-i", JSON.stringify(rejected), "--json"]),
  )
  const lookup = report.results.lookup
  assert.deepEqual(lookup.value, {
    _adt: "Result",
    _tag: "Err",
    error: { _tag: "PaymentDeclined", reason: "negative" },
  })
  assert.deepEqual(
    lookup.matchedArms.map((arm) => arm.ruleId),
    ["lookup#0"],
  )
  return { source: order, legacyOrder, input: rejected, lookup, mermaid }
}

// Preserve the real browser resolver and inspect imports before Vite can stub Node modules.
function rejectNode(stage) {
  const violations = []
  return {
    name: "reject-node",
    enforce: "pre",
    resolveId(id, importer) {
      if (importer && isBuiltin(id)) violations.push({ id, importer })
    },
    buildEnd() {
      for (const { id, importer } of violations) {
        const queue = [[importer]]
        const seen = new Set()
        for (const chain of queue) {
          const current = chain[0]
          if (seen.has(current)) continue
          seen.add(current)
          const info = this.getModuleInfo(current)
          if (info?.isEntry) {
            this.error([...chain.map((path) => relative(stage, path)), id].join(" -> "))
          }
          for (const parent of [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])]) {
            queue.push([parent, ...chain])
          }
        }
        this.error(importer + " -> " + id)
      }
    },
  }
}

export async function checkBrowser(stage) {
  const entry = join(stage, "browser.mjs")
  const examples = join(
    stage,
    "node_modules/@stateclause/compiler/dist/skills/stateclause/examples",
  )
  const fulfillment = read(join(examples, "fulfillment.sc"))
  const triageFile = join(examples, "triage.sc")
  writeFileSync(
    entry,
    `
    import {createActor, initialTransition, transition} from "xstate"
    import {
      analyzeStatechartSource, evalStatechartSource, outlineStatechartSource, validateStatechartSource,
      loadLiveMachine, createLiveMachineStore, simulateStatechartSource, testStatechartSource,
    } from "@stateclause/compiler/browser"
    export async function runMachine() {
      const source = ${JSON.stringify(order)}
      const { event } = ${JSON.stringify(rejected)}
      const scenarios = [{ initial: { allowedEffects: [] }, steps: [{ event, allowedTargets: ["Denied"], status: "done" }] }]
      const contract = { events: { CHECK: { amount: "number" } }, scenarios }
      const observations = []
      function onRuleTrace({ outcome, rules }) {
        observations.push([outcome, rules.map(r => [r.ruleset, r.matchedArms.map(a => a.ruleId)])])
      }
      const store = createLiveMachineStore({ contract, onRuleTrace })
      const loaded = await loadLiveMachine(source, { contract, onRuleTrace })
      if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors))
      const [initial] = initialTransition(loaded.machine)
      const [next] = transition(loaded.machine, initial, event)
      const actor = createActor(loaded.machine).start()
      actor.send(event)
      const state = actor.getSnapshot().value
      actor.stop()
      await store.apply(source)
      const changed = await store.apply(source.replace("final Denied", "state Denied {}"))
      const invalid = await store.apply("// empty")
      const limited = await simulateStatechartSource(source, { steps: [{ event }], maxExpressionSteps: 1 })
      const trace = await simulateStatechartSource({ ...limited.replay, maxExpressionSteps: 20_000, traceRules: true })
      const expected = { state, calls: [], rules: [{ ruleset: "lookup", value: trace.trace[1].rules[0].value }] }
      const test = await testStatechartSource(source, { initial: trace.trace[0], steps: [{ event, expected }] })
      return { state, computed: next.value, observations, protocol: changed.errors[0].code, invalid: invalid.ok, version: store.getCurrent().version, test: test.ok, rule: expected.rules[0].value, limit: limited.error.limit }
    }
    export const analysis = analyzeStatechartSource(${JSON.stringify(order)})
    export const declarations = validateStatechartSource(${JSON.stringify(sharedTypes)})
    export const wrapped = outlineStatechartSource(${JSON.stringify(wrappedQuery)})
    export const migration = validateStatechartSource(${JSON.stringify(legacyOrder)})
    export const binding = validateStatechartSource(${JSON.stringify(ambiguous)})
    export const route = validateStatechartSource(${JSON.stringify(routing)})
    export const resume = evalStatechartSource(${JSON.stringify(fulfillment)}, { context: {}, event: { type: "RESUME", approved: true } })
    export const triage = input => evalStatechartSource(${JSON.stringify(read(triageFile))}, input)
    export const result = evalStatechartSource(${JSON.stringify(sample)},${JSON.stringify(input)})
  `,
  )
  const bundle = await build({
    root: stage,
    configFile: false,
    logLevel: "silent",
    plugins: [rejectNode(stage)],
    build: { write: false, minify: false, lib: { entry, formats: ["iife"], name: "Smoke" } },
  })
  const [{ output }] = bundle
  const {
    result,
    analysis,
    migration,
    binding,
    route,
    resume,
    triage,
    wrapped,
    declarations,
    runMachine,
  } = runInNewContext(
    output[0].code + "\nSmoke",
    {
      TextEncoder,
      TextDecoder,
      AbortController,
      URL,
      setTimeout,
      clearTimeout,
      queueMicrotask,
      console,
    },
    { codeGeneration: { strings: false, wasm: false } },
  )
  assert.deepEqual(structuredClone(await runMachine()), {
    state: "Denied",
    protocol: "host-protocol-status",
    computed: "Denied",
    observations: [
      ["computed", []],
      ["computed", [["lookup", ["lookup#0"]]]],
      ["committed", []],
      ["committed", [["lookup", ["lookup#0"]]]],
    ],
    limit: { kind: "expression-steps", used: 2, max: 1 },
    invalid: false,
    version: 1,
    test: true,
    rule: { _adt: "Result", _tag: "Err", error: { _tag: "PaymentDeclined", reason: "negative" } },
  })
  const report = await analysis
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.ok, true)
  const [machine] = report.view.machines
  assert.equal(machine.states[0].transitions[0].arms[0].target, "Denied")
  assert.equal(machine.rulesets[0].arms[0].condition.op, "<")
  assert.equal((await result).results.score.value, 7)
  assert.equal(
    (await wrapped).machines[0].contracts.slots[0].success,
    "Awaited<Readonly<Promise<string>>>",
  )
  assert.equal((await declarations).ok, true)
  assert.equal((await declarations).machineName, null)
  checkResume(await resume)
  assert.equal((await binding).ok, false)
  assert.equal((await binding).diagnostics[0].code, "ambiguous-error-binding")
  assert.equal((await route).diagnostics.length, 0)
  checkMigration(await migration)

  // Compare the entire trace (including source lines and step budgets) across realms.
  const cli = createRequire(entry).resolve("@stateclause/compiler/cli")
  for (const [score, repeat, hits, total] of [
    [80, true, [0, 1], 12],
    [70, false, [0], 10],
    [69, true, [1], 2],
    [69, false, [], 0],
  ]) {
    const payload = { context: { limit: 70 }, event: { type: "REPORT", score, repeat } }
    const args = [cli, "eval", triageFile, "-i", JSON.stringify(payload), "--json"]
    const report = JSON.parse(runNode(stage, args))
    const live = await triage(payload)
    assert.ok(report.ok && live.ok)
    assert.deepEqual(structuredClone(live.results), report.results)
    const { points, count } = report.results
    assert.equal(points.value, total)
    assert.deepEqual(
      points.matchedArms.map((arm) => arm.ruleId),
      hits.map((i) => "points#" + i),
    )
    assert.equal(count.strategy, "count")
    assert.equal(count.value, hits.length)
    assert.deepEqual(count.facts, { high: score >= 70, urgent: score >= 70 && repeat })
    assert.deepEqual(
      count.matchedArms.map((arm) => [arm.ruleId, arm.result]),
      hits.map((i) => ["count#" + i, 1]),
    )
  }
}

function checkResume(report) {
  assert.equal(report.ok, true)
  assert.equal(report.results.canResume.value, true)
  assert.equal(report.results.canResume.matchedArms[0].ruleId, "canResume#0")
}

function runNode(stage, args, input) {
  return execFileSync(process.execPath, args, {
    cwd: stage,
    input,
    stdio: "pipe",
    encoding: "utf8",
    timeout: 30000,
  })
}

function checkSkillInstall(stage, dest, cli) {
  const install = () => runNode(stage, [cli, "install-skill"])
  const source = join(dest, "dist/skills/stateclause")
  const skill = join(stage, ".agents/skills/stateclause")
  const instructions = join(stage, "AGENTS.md")
  writeFileSync(instructions, "Project instructions")
  const message = install()
  assert.match(message, /\.agents\/skills\/stateclause\/SKILL\.md/)
  assert.match(message, /\.sc\b/)
  assert.match(message, /pnpm exec stateclause check light\.sc/)
  const files = readdirSync(source, { recursive: true, withFileTypes: true })
  for (const file of files.filter((entry) => entry.isFile())) {
    const path = join(file.parentPath, file.name)
    assert.equal(read(join(skill, relative(source, path))), read(path))
  }
  const repeated = install()
  assert.match(repeated, /already installed/i)
  assert.match(repeated, /pnpm exec stateclause check light\.sc/)
  assert.equal(read(instructions), "Project instructions")
  return skill
}

export async function checkCommands(stage, dest, runtime) {
  const resolve = createRequire(join(stage, "package.json")).resolve
  const pkg = manifest(dest)
  function bin(name) {
    const path = pkg.bin[`statechart-${name}`]
    assert.equal(path, pkg.exports[`./${name}`].default)
    return resolve(pkg.name + "/" + name)
  }
  const run = (args, input) => runNode(stage, args, input)
  // Use only examples installed with the standalone skill and the local CLI.
  const skill = checkSkillInstall(stage, dest, bin("cli"))
  const examples = join(skill, "examples")
  const fulfillment = join(examples, "fulfillment.sc")
  const resume = JSON.stringify({ event: { type: "RESUME", approved: true } })
  checkResume(JSON.parse(run([bin("cli"), "eval", fulfillment, "-i", resume, "--json"])))
  run([bin("cli"), "generate", fulfillment, "--mermaid", "-d", "guards"])
  const guards = read(join(stage, "guards/fulfillment.mmd"))
  assert.ok(guards.includes("PAUSE [guard canPause and !guard isLocked]"))
  assert.ok(guards.includes("RESUME [ruleset canResume(event)]"))
  const route = join(examples, "route-result.sc")
  run([bin("cli"), "check", route])
  run([bin("cli"), "generate", route, "--mermaid", "-d", "routing"])
  assert.match(read(join(stage, "routing/route-result.machine.ts")), /implementRouteResult/)
  assert.match(
    read(join(stage, "routing/route-result.mmd")),
    /onDone \[event.output => Result.Ok\(n\) if n >= ctx.minimum\]/,
  )
  const validation = JSON.parse(
    run([bin("cli"), "validate", join(examples, "triage.sc"), "--json"]),
  )
  assert.equal(validation.ok, true)
  assert.deepEqual(
    validation.files[0].diagnostics.map(({ code }) => code),
    ["max-without-fallback"],
  )
  const delivery = [
    bin("cli"),
    "emit-pkg",
    join(examples, "delivery"),
    "--effect",
    "-d",
    "delivery",
  ]
  run(delivery)
  run([...delivery, "--check"])
  assert.match(read(join(stage, "delivery/src/effect.ts")), /implementDispatchEffect/)
  assert.match(read(join(stage, "delivery/src/index.ts")), /implementDispatch\(/)

  const consumer = sample.replace("score(event: GO) -> number", "score(event: GO) -> Score")
  writeFileSync(join(stage, "types.sc"), "type Score = number")
  writeFileSync(join(stage, "sample.sc"), consumer)
  assert.equal(JSON.parse(run([bin("cli"), "validate", ".", "--json"])).ok, true)
  writeFileSync(join(stage, "unrelated.sc"), "type Score = ")

  const generate = [bin("cli"), "generate", "sample.sc", "--mermaid"]
  run(generate)
  run([...generate, "--check"])
  const generated = read(join(stage, "generated/sample.machine.ts"))
  assert.match(generated, /export function implementSample\(/)
  assert.match(generated, /=== 3/)
  assert.doesNotMatch(generated, /\$toBe/)
  assert.match(generated, /export const rulesSample/)
  assert.match(generated, /type Score = number/)
  assert.match(read(join(stage, "generated/sample.mmd")), /stateDiagram-v2/)
  run([bin("cli"), "generate", "sample.sc", "--target", "v6", "-d", "explicit"])
  assert.equal(read(join(stage, "explicit/sample.machine.ts")), generated)
  assert.throws(
    () => run([bin("cli"), "generate", "sample.sc", "--target", "v4", "-d", "unsupported"]),
    (err) => {
      assert.equal(err.status, 1)
      assert.match(err.stderr, /--target.*v4.*v6/)
      return true
    },
  )
  assert.ok(!existsSync(join(stage, "unsupported")))
  const report = JSON.parse(
    run([bin("cli"), "eval", "sample.sc", "--input", JSON.stringify(input), "--json"]),
  )
  assert.equal(report.results.score.value, 7)
  writeFileSync(join(stage, "bad-input.json"), JSON.stringify({ ctx: {}, event: input.event }))
  assert.throws(
    () => run([bin("cli"), "eval", "sample.sc", "-i", "@bad-input.json", "--json"]),
    (err) => {
      assert.equal(err.status, 1)
      const failure = JSON.parse(err.stdout)
      assert.equal(failure.ok, false)
      assert.match(failure.error, /ctx.*context/)
      return true
    },
  )
  const outline = run([bin("cli"), "outline", "sample.sc"])
  assert.match(outline, /idle \(atomic\)/)
  assert.match(outline, /layer=structure dataOnly=false effectsExecuted=false/)
  assert.match(outline, /UNSUPPORTED_STRUCTURE/)
  const outlineReport = JSON.parse(run([bin("cli"), "outline", "sample.sc", "--json"]))
  assert.equal(outlineReport.ok, true)
  assert.equal(outlineReport.files[0].machines[0].structure.definition, null)
  assert.deepEqual(outlineReport.files[0].machines[0].predicates, [
    { name: "high", input: [{ name: "n", type: "number" }] },
  ])
  assert.deepEqual(outlineReport.files[0].machines[0].contracts.slots, [])
  mkdirSync(join(stage, "shared"))
  const declarations = join(stage, "shared", "types.sc")
  writeFileSync(declarations, sharedTypes)
  const { file, ...staticReport } = JSON.parse(
    run([bin("cli"), "validate", declarations, "--json"]),
  ).files[0]
  assert.equal(relative(file, declarations), "")
  assert.equal(staticReport.ok, true)
  assert.equal(staticReport.machineName, null)
  writeFileSync(
    join(stage, "compare.sc"),
    `machine Compare {
    context { xx: number = 1 }
    facts { wrong = ctx.xx == ctx }
    ruleset result -> boolean { _ => facts.wrong }
  }`,
  )
  for (const command of ["validate", "eval"]) {
    const args = command === "eval" ? ["-i", "{}"] : []
    assert.throws(
      () => run([bin("cli"), command, "compare.sc", "--json", ...args]),
      (err) => {
        assert.equal(err.status, 1)
        const report = JSON.parse(err.stdout)
        assert.equal(report.ok, false)
        const { diagnostics } = command === "validate" ? report.files[0] : report
        assert.deepEqual(
          diagnostics.map((d) => d.code),
          ["incompatible-comparison"],
        )
        return true
      },
    )
  }
  const scenario = {
    ...checkOrder(run, bin("cli"), stage),
    wrappedQuery,
    sharedTypes,
    staticReport,
  }
  writeFileSync(join(stage, "binding.sc"), ambiguous)
  assert.throws(
    () => run([bin("cli"), "check", "binding.sc"]),
    (err) => {
      assert.equal(err.status, 1)
      assert.match(err.stderr, /Timeout\(\)/)
      return true
    },
  )
  assert.throws(
    () => run([bin("cli"), "validate", "binding.sc", "--json"]),
    (err) => {
      assert.equal(err.status, 1)
      const report = JSON.parse(err.stdout)
      assert.equal(report.ok, false)
      assert.equal(report.files[0].diagnostics[0].code, "ambiguous-error-binding")
      return true
    },
  )
  const prompt = join(dest, "prompts/statechart-system-prompt.md")
  const guides = {
    "system-prompt": read(
      join(
        import.meta.dirname,
        "../packages/statechart-compiler/prompts/statechart-system-prompt.md",
      ),
    ),
    "full-manual": read(join(import.meta.dirname, "../docs/DSL-SYNTAX.md")),
  }
  const mcp = (missing) => checkMcp(run, bin("mcp"), guides, missing, scenario, pkg.version)
  mcp()
  await checkLsp(stage, bin("lsp"), consumer, order, legacyOrder)

  // Only smoke-packages supplies a disposable copy and the multi-package runtime fixture.
  if (!runtime) return
  const edited = join(skill, "references/language.md")
  writeFileSync(edited, "Local notes")
  assert.throws(
    () => run([bin("cli"), "install-skill"]),
    (err) => {
      assert.equal(err.status, 1)
      assert.match(err.stderr, /different content/i)
      return true
    },
  )
  assert.equal(read(edited), "Local notes")
  for (const name of ["cli", "lsp", "mcp"]) {
    await without(bin(name), () => bin(name), /Cannot find module/)
  }
  for (const name of ["@stateclause/reasoner", pkg.name]) {
    await without(resolve(name), () => run([runtime]), /ERR_MODULE_NOT_FOUND/)
  }
  await without(resolve(pkg.name + "/browser"), () => checkBrowser(stage), /browser/i)
  await without(prompt, () => mcp("system-prompt"))
  await without(join(dest, "dist/DSL-SYNTAX.md"), () => mcp("full-manual"))

  const browser = resolve(pkg.name + "/browser")
  const source = read(browser)
  writeFileSync(join(dest, "dist/indirect.mjs"), 'import "node:fs"')
  writeFileSync(browser, source + '\nimport "./indirect.mjs"')
  await assert.rejects(checkBrowser(stage), /dist[\\/]browser.mjs -> .*indirect.mjs -> node:fs/)
}

async function without(path, check, expected) {
  renameSync(path, path + ".missing")
  try {
    if (expected) await assert.rejects(async () => check(), expected)
    else await check()
  } finally {
    renameSync(path + ".missing", path)
  }
}
