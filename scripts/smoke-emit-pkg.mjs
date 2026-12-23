import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

const root = resolve(import.meta.dirname, "..")
const cli = join(root, "packages/statechart-compiler/dist/cli/main.mjs")
const pnpm = process.env.npm_execpath ?? "pnpm"
const store = execFileSync(pnpm, ["store", "path"], { cwd: root, encoding: "utf8" }).trim()
const stage = mkdtempSync(join(realpathSync(tmpdir()), "stateclause emit-pkg-"))
const source = join(stage, "module")
const standaloneSource = join(stage, "standalone-module")
const legacySource = join(stage, "legacy-module")
const output = join(stage, "lights")
const consumer = join(stage, "consumer")
const name = "@example/lights"
const xstate = "6.0.0-beta.14"
const command = [cli, "emit-pkg", source, "-d", output, "--name", name]
const read = (path) => readFileSync(path, "utf8")
const emit = () => execFileSync(process.execPath, command, { cwd: stage, stdio: "inherit" })

function run(cwd, ...args) {
  execFileSync(pnpm, args, { cwd, stdio: "inherit" })
}

function install(cwd) {
  writeFileSync(
    join(cwd, "pnpm-workspace.yaml"),
    `packages: []\nminimumReleaseAgeExclude:\n  - xstate@${xstate}\n`,
  )
  run(
    cwd,
    "install",
    "--prefer-offline",
    "--store-dir",
    store,
    "--package-import-method=copy",
    "--strict-peer-dependencies",
    "--ignore-scripts",
    "--no-frozen-lockfile",
  )
}

function snapshot() {
  return Object.fromEntries(
    readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [
        join(entry.parentPath, entry.name),
        read(join(entry.parentPath, entry.name)),
      ]),
  )
}

function checkGeneration() {
  for (const dir of ["basics", "fog-harbor"])
    cpSync(join(root, "examples/models", dir), source, { recursive: true })
  writeFileSync(
    join(source, "gate.sc"),
    `
machine Gate {
  events { OPEN(note: string) }
  actions { logTransition(note: string) }
  guards { canPass(note: string) }
  initial locked
  state locked {
    on OPEN [canPass(event.note)] -> unlocked / logTransition(event.note)
  }
  final unlocked
}
`,
  )
  writeFileSync(
    join(source, "session.sc"),
    `
machine Session {
  context { label: string = "trial" limit: number = 7 }
  events { OPEN(level: number) MOVE RESET PAUSE RESUME }
  actions { trace(note: string) }
  guards { allowed(level: number, limit: number) }
  initial lobby
  state lobby {
    initial ready
    exit trace("exit lobby")
    on OPEN -> denied / trace("parent")
    state ready {
      exit trace("exit ready")
      on OPEN [allowed(event.level, ctx.limit)] -> running / trace(ctx.label)
    }
  }
  state denied {
    entry trace("enter denied")
    on RESUME -> lobby
  }
  state running {
    initial lanes
    entry trace("enter running")
    on PAUSE -> paused
    parallel lanes {
      region left {
        initial waiting
        state waiting {
          entry trace("enter left")
          exit trace("exit left")
          on MOVE -> moved / trace("left")
          after 10ms -> moved / trace("timeout")
        }
        state moved { entry trace("moved left") on RESET -> waiting }
      }
      region right {
        initial waiting
        state waiting {
          entry trace("enter right")
          exit trace("exit right")
          on MOVE -> moved / trace("right")
        }
        state moved { entry trace("moved right") on RESET -> waiting }
      }
    }
  }
  state paused { on RESUME -> running }
}
`,
  )
  // Freeze the seven comparable fixtures before adding v6-only syntax.
  cpSync(source, legacySource, {
    recursive: true,
    filter: (path) => path !== join(source, "fog-harbor.sc"),
  })
  for (const file of ["payment-receipt.sc", "payment-status.sc", "payment-routing.sc"]) {
    copyFileSync(join(root, "examples/models/features", file), join(source, file))
  }
  // Only emit-pkg accepts a module containing a parent with child invokes.
  cpSync(source, standaloneSource, { recursive: true })
  writeFileSync(join(source, "ticket.sc"), "newtype Ticket = string\n")
  writeFileSync(
    join(source, "payment-flow.sc"),
    `
machine PaymentFlow {
  input { orderId: Ticket }
  context { id: Ticket = input.orderId }
  output: Ticket
  actions { audit(ticket: Ticket) }
  actors { charge(orderId: Ticket): Promise<Ticket> }
  initial charging
  state charging {
    entry audit(ctx.id)
    invoke charge(ctx.id) {
      onDone -> paid assign { id = event.output }
    }
  }
  final paid output ctx.id
}
`,
  )
  writeFileSync(
    join(source, "checkout.sc"),
    `
machine Checkout {
  input { orderId: Ticket }
  context { id: Ticket = input.orderId }
  output: Ticket
  actions { audit(ticket: Ticket) }
  events { PAY SWITCH }
  initial ready
  state ready { on PAY -> charging }
  state charging {
    invoke primary: PaymentFlow(orderId: ctx.id) {
      onDone -> finished assign { id = event.output } / audit(event.output)
    }
    on SWITCH -> retry
  }
  state retry {
    invoke backup: PaymentFlow(orderId: ctx.id) {
      onDone -> finished assign { id = event.output } / audit(event.output)
    }
  }
  final finished output ctx.id
}
`,
  )
  emit()
  const host = join(output, "host.ts")
  writeFileSync(host, "// host-owned\n")
  const before = snapshot()
  emit()
  assert.deepEqual(snapshot(), before)
  const entry = join(output, "src/index.ts")
  writeFileSync(entry, "// host edit\n")
  const edited = snapshot()
  const failure = spawnSync(process.execPath, command, { cwd: stage, encoding: "utf8" })
  assert.ifError(failure.error)
  assert.ok(failure.status > 0, "must reject a modified generated entry")
  assert.match(failure.stderr, /index\.ts/)
  assert.deepEqual(snapshot(), edited)
  writeFileSync(entry, before[entry])

  install(output)
  run(output, "run", "build")
  const manifest = join(output, "package.json")
  const built = read(manifest)
  const pkg = JSON.parse(built)
  assert.equal(pkg.name, name)
  assert.equal(pkg.peerDependencies.xstate, xstate)
  assert.deepEqual(Object.keys(pkg.exports).sort(), [".", "./package.json"])
  emit()
  assert.equal(read(manifest), built)
  assert.equal(read(host), before[host])
  run(output, "--silent", "pack", "--out", join(stage, "lights.tgz"))
}

function checkTypes(...files) {
  execFileSync(
    process.execPath,
    [
      join(output, "node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "ES2024",
      "--allowImportingTsExtensions",
      ...files,
    ],
    { cwd: consumer, stdio: "inherit" },
  )
}

function buildLookup(id) {
  const model = join(stage, id + "-module")
  const pkg = join(stage, id)
  mkdirSync(model)
  copyFileSync(join(import.meta.dirname, "effect-pkg/lookup.sc"), join(model, "lookup.sc"))
  execFileSync(process.execPath, [cli, "emit-pkg", model, "-d", pkg, "--name", "@example/" + id], {
    cwd: stage,
    stdio: "inherit",
  })
  install(pkg)
  run(pkg, "run", "build")
  run(pkg, "--silent", "pack", "--out", join(stage, id + ".tgz"))
  return "file:../" + id + ".tgz"
}

function checkConsumer() {
  mkdirSync(consumer)
  const dependencies = {
    [name]: "file:../lights.tgz",
    xstate,
    "@example/primary": buildLookup("primary"),
    "@example/backup": buildLookup("backup"),
  }
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ type: "module", dependencies }))
  install(consumer)
  copyFileSync(
    join(import.meta.dirname, "effect-pkg/cross-package.mts.txt"),
    join(consumer, "cross-package.mts"),
  )
  const installed = realpathSync(join(consumer, "node_modules", name))
  assert.ok(installed.startsWith(realpathSync(consumer) + sep))
  assert.deepEqual(
    readdirSync(installed)
      .filter((file) => file !== "node_modules")
      .sort(),
    ["dist", "package.json"],
  )
  writeFileSync(
    join(consumer, "types.mts"),
    `
import { createActor, type OutputFrom } from "xstate"
import {
  implementPaymentReceipt, implementPaymentRouting, implementPaymentStatus, implementTrafficLight, implementGate, implementSession, implementCheckoutFlow,
  implementOrderFlow, implementRiskOrderFlow, implementEmotionIntakeEngine,
  implementFogHarbor, rulesFogHarbor, rulesEmotionIntakeEngine, type Money, type EmotionTrigger
} from "@example/lights"
const harbor = createActor(implementFogHarbor({}))
harbor.send({ type: "TUNE", frequency: "1742" })
// @ts-expect-error tuning requires a string frequency
harbor.send({ type: "TUNE", frequency: 1742 })
const progress: number = rulesFogHarbor.evalRule_progress({
  context: harbor.getSnapshot().context, event: { type: "INSPECT" },
})
const payment = implementPaymentReceipt({
  actions: { audit(receipt) { receipt.toUpperCase() } },
  actors: { async charge(id) { return id.toUpperCase() } },
})
createActor(payment, { input: { orderId: "example" } })
// @ts-expect-error input is required
createActor(payment)
// @ts-expect-error orderId must be a string
createActor(payment, { input: { orderId: 1 } })
type Result = OutputFrom<typeof payment>
const paid: Result = "receipt"
const failed: Result = null
declare const result: Result
const receipt: string | null = result
// @ts-expect-error a failure has no receipt
const guaranteedReceipt: string = result
// @ts-expect-error only string and null are valid
const invalid: Result = false
const routing = implementPaymentRouting({ actions: { notify() {} } })
const review = createActor(routing, { input: { amount: 101, ticket: "review" } })
const amount: number | undefined = review.getSnapshot().getInputs()["PaymentRouting.Check.Review"]?.amount
// @ts-expect-error the review amount is a number
const badAmount: string = review.getSnapshot().getInputs()["PaymentRouting.Check.Review"]!.amount
review.send({ type: "APPROVE" })
// @ts-expect-error container completion is internal
review.send({ type: "xstate.done.state" })
const status = createActor(implementPaymentStatus({
  actions: {
    requestPayment(currency) { currency.toUpperCase() },
    showFailure(reason) { reason.toUpperCase() },
    showReceipt(receipt) { receipt.toUpperCase() },
  },
}))
status.send({ type: "FAIL", reason: "declined" })
const snapshot = status.getSnapshot()
const reason: string | undefined = snapshot.getInputs()["PaymentStatus.Failed"]?.reason
// @ts-expect-error a failure reason is a string
const code: number = snapshot.getInputs()["PaymentStatus.Failed"]!.reason
// @ts-expect-error state input is local to Failed
snapshot.context.reason
// @ts-expect-error receipt may be null outside Settled
const unsettled: string = snapshot.context.receipt
if (snapshot.matches("Settled")) {
  const settled: string = snapshot.context.receipt
  // @ts-expect-error the refined receipt is a string
  const invalidReceipt: number = snapshot.context.receipt
}
const order = {
  actions: { logStart() {}, incRetry() {}, recordError(reason: unknown) {}, notifyUser(msg: string) {} },
  guards: { canRetry: () => false, isHighValue: (amount: number) => amount >= 10000 }
}
createActor(implementOrderFlow({
  ...order,
  actors: { async chargeCard(orderId, signal) { signal.throwIfAborted(); return orderId.toUpperCase() } }
})).send({ type: "SUBMIT", amount: 10 })
// @ts-expect-error chargeCard must resolve a string
implementOrderFlow({ ...order, actors: { chargeCard: async () => 42 } })
// @ts-expect-error the host must handle arbitrary rejections
implementOrderFlow({ ...order, actions: { ...order.actions, recordError(reason: string) {} }, actors: { chargeCard: async () => "ok" } })
const risk = createActor(implementRiskOrderFlow({
  actions: { notifyReviewer(reason: string) {}, recordReject(reason: string) {} }
}))
const money: Money = { amount: 10000, currency: "CNY" }
risk.send({ type: "SUBMIT", money })
// @ts-expect-error currency must belong to the declared union
risk.send({ type: "SUBMIT", money: { amount: 10, currency: "EUR" } })
const emotion = createActor(implementEmotionIntakeEngine({
  actions: { recordTrigger(reason: string) {}, recordPeak(level: number) {} }
}))
const event = { type: "STIMULUS", kind: "praise", intensity: 10 } as const
emotion.send(event)
const trigger: EmotionTrigger = rulesEmotionIntakeEngine.evalRule_evaluateTrigger({
  context: emotion.getSnapshot().context, event
})
createActor(implementCheckoutFlow({})).send({ type: "PAY_OK" })
const session = createActor(implementSession({
  actions: { trace(note: string) { note.toUpperCase() } },
  guards: { allowed: (level: number, limit: number) => level >= limit },
}))
session.send({ type: "OPEN", level: 9 })
// @ts-expect-error nested transition payload
session.send({ type: "OPEN", level: "9" })
const actions = { logTransition: (note: string) => { note.toUpperCase() } }
const guards = { canPass: (note: string) => note === "ok" }
const light = createActor(implementTrafficLight({ actions }))
light.send({ type: "NEXT" })
const gate = createActor(implementGate({ actions, guards }))
gate.send({ type: "OPEN", note: "ok" })
// @ts-expect-error omitted action group
implementTrafficLight({})
// @ts-expect-error missing action slot
implementTrafficLight({ actions: {} })
// @ts-expect-error wrong action parameter
implementTrafficLight({ actions: { logTransition: (note: number) => {} } })
// @ts-expect-error actions must return void
implementTrafficLight({ actions: { logTransition: async () => {} } })
// @ts-expect-error missing guard slot
implementGate({ actions, guards: {} })
// @ts-expect-error guards must be synchronous
implementGate({ actions, guards: { canPass: async () => true } })
// @ts-expect-error event payload is required
gate.send({ type: "OPEN" })
// @ts-expect-error events are local to the machine
light.send({ type: "OPEN", note: "ok" })
`,
  )
  checkTypes("types.mts", "cross-package.mts")
  writeFileSync(
    join(consumer, "runtime.mjs"),
    `
import assert from "node:assert/strict"
import { createActor } from "xstate"
import * as api from "@example/lights"
assert.deepEqual(Object.keys(api).sort(), [
  "Decision", "Discovery", "EmotionTrigger", "JournalEntry", "MissingClue", "Option", "OrderId", "Result",
  "RiskLevel", "SpeakerId", "StaticNoise", "StimulusTone", "Ticket",
  "implementCheckout", "implementCheckoutFlow", "implementEmotionIntakeEngine", "implementFogHarbor", "implementGate", "implementOrderFlow",
  "implementPaymentFlow", "implementPaymentReceipt", "implementPaymentRouting", "implementPaymentStatus", "implementRiskOrderFlow", "implementSession", "implementTrafficLight",
  "rulesEmotionIntakeEngine", "rulesFogHarbor", "rulesPaymentRouting", "rulesRiskOrderFlow"
])
assert.throws(() => api.implementTrafficLight({ actions: {} }), { name: "TypeError", message: /logTransition/ })
const steps = []
const actions = { logTransition(note) { steps.push(note) } }
assert.throws(() => api.implementGate({ actions }), { name: "TypeError", message: /canPass/ })
const gateSteps = []
const gate = createActor(api.implementGate({
  actions: { logTransition(note) { gateSteps.push(note) } },
  guards: { canPass: note => note === "ok" },
}))
const light = createActor(api.implementTrafficLight({ actions }))
try {
  gate.start()
  light.start()
  assert.ok(light.getSnapshot().matches("red"))
  light.send({ type: "NEXT" })
  assert.ok(light.getSnapshot().matches("green"))
  gate.send({ type: "OPEN", note: "no" })
  assert.ok(gate.getSnapshot().matches("locked"))
  gate.send({ type: "OPEN", note: "ok" })
  assert.equal(gate.getSnapshot().status, "done")
  assert.deepEqual(gateSteps, ["ok"])
  assert.deepEqual(steps, ["red -> green"])
} finally {
  gate.stop()
  light.stop()
}
`,
  )
  execFileSync(process.execPath, ["runtime.mjs"], { cwd: consumer, stdio: "inherit" })
}

function checkChildren() {
  writeFileSync(
    join(consumer, "children.mts"),
    `
import { createActor, type OutputFrom } from "xstate"
import { Ticket, implementCheckout, implementPaymentFlow } from "@example/lights"

const actions = { audit(ticket: Ticket) { ticket.value.toUpperCase() } }
const primary = implementPaymentFlow({ actions, actors: { async charge(id) { return id } } })
const backup = implementPaymentFlow({ actions, actors: { async charge() { return Ticket("ok") } } })
const parent = implementCheckout({ actions, children: { primary, backup } })
const input = { orderId: Ticket("one") }
const child = createActor(primary, { input })
createActor(parent, { input }).send({ type: "PAY" })
declare const paid: OutputFrom<typeof primary>
const receipt: OutputFrom<typeof parent> = paid
const ticket: Ticket = receipt
// @ts-expect-error plain objects lack the shared Ticket brand
const forged: OutputFrom<typeof parent> = { _tag: "Ticket", value: "one" }
// @ts-expect-error binding primary does not fill backup
implementCheckout({ actions, children: { primary } })
// @ts-expect-error another machine with the same input and output cannot fill primary
implementCheckout({ actions, children: { primary: parent, backup } })
// @ts-expect-error invoke needs bound logic, not a running instance
implementCheckout({ actions, children: { primary: child, backup } })
// @ts-expect-error the parent's audit slot is independent of the child's
implementCheckout({ children: { primary, backup } })
`,
  )
  checkTypes("children.mts")
  const script = "check-emitted-children.mjs"
  copyFileSync(join(import.meta.dirname, script), join(consumer, script))
  execFileSync(process.execPath, [script], { cwd: consumer, stdio: "inherit" })
}

function writePaymentProbe() {
  writeFileSync(
    join(consumer, "payment.mjs"),
    `
import assert from "node:assert/strict"
import { setImmediate } from "node:timers/promises"
import { createActor } from "xstate"
const { implementPaymentReceipt, implementPaymentRouting, implementPaymentStatus } = await import(process.argv[2])
const audit = []
const payment = implementPaymentReceipt({
  actions: { audit(receipt) { audit.push(receipt) } },
  actors: {
    async charge(id) {
      if (id === "declined") throw new Error("declined")
      return "receipt-" + id
    },
  },
})
for (const [orderId, state, receipt] of [["one", "paid", "receipt-one"], ["declined", "failed", null]]) {
  const actor = createActor(payment, { input: { orderId } }).start()
  const initial = actor.getSnapshot()
  await setImmediate()
  const done = actor.getSnapshot()
  assert.deepEqual(initial.context, { id: orderId, receipt: null })
  assert.equal(done.status, "done")
  assert.equal(done.value, state)
  assert.deepEqual(done.context, { id: orderId, receipt })
  assert.equal(done.output, receipt)
}
assert.deepEqual(audit, ["receipt-one"])

const actions = []
const status = createActor(implementPaymentStatus({
  actions: {
    requestPayment(currency) { actions.push(["request", currency]) },
    showFailure(reason) { actions.push(["failure", reason]) },
    showReceipt(receipt) { actions.push(["receipt", receipt]) },
  },
})).start()
function checkStatus(state, inputs, receipt) {
  const snapshot = status.getSnapshot()
  assert.ok(snapshot.matches(state), "expected " + state)
  assert.deepEqual(snapshot.getInputs(), inputs)
  assert.deepEqual(snapshot.context, { receipt })
}
try {
  checkStatus("Pending", { "PaymentStatus.Pending": { currency: "USD" } }, null)
  status.send({ type: "FAIL", reason: "declined" })
  checkStatus("Failed", { "PaymentStatus.Failed": { reason: "declined" } }, null)
  status.send({ type: "RETRY", currency: "EUR" })
  checkStatus("Pending", { "PaymentStatus.Pending": { currency: "EUR" } }, null)
  status.send({ type: "SETTLE", receipt: "receipt-two" })
  checkStatus("Settled", {}, "receipt-two")
  status.send({ type: "CLOSE" })
  checkStatus("Closed", {}, "receipt-two")
  assert.equal(status.getSnapshot().status, "done")
  assert.deepEqual(actions, [
    ["request", "USD"], ["failure", "declined"], ["request", "EUR"], ["receipt", "receipt-two"],
  ])
} finally {
  status.stop()
}

for (const [amount, decision] of [[0], [100], [101, "APPROVE"], [101, "DECLINE"]]) {
  let notifications = 0
  const routing = implementPaymentRouting({ actions: { notify() { notifications++ } } })
  const actor = createActor(routing, { input: { amount, ticket: "ticket" } }).start()
  try {
    if (decision) {
      const snapshot = actor.getSnapshot()
      assert.deepEqual(snapshot.value, { Check: "Review" })
      assert.equal(snapshot.getInputs()["PaymentRouting.Check.Review"].amount, amount)
      assert.equal(snapshot.context.receipt, null)
      actor.send({ type: decision })
    }
    const processing = amount > 0 && decision !== "DECLINE"
    if (processing) {
      assert.deepEqual(actor.getSnapshot().value, { Processing: { billing: "Charging", records: "Archiving" } })
      actor.send({ type: "CHARGED" })
      assert.deepEqual(actor.getSnapshot().value, { Processing: { billing: "Paid", records: "Archiving" } })
      assert.equal(actor.getSnapshot().context.receipt, null)
      assert.equal(notifications, 0)
      actor.send({ type: "ARCHIVED" })
    }
    const done = actor.getSnapshot()
    assert.equal(done.status, "done")
    assert.equal(done.value, decision === "DECLINE" ? "Rejected" : "Complete")
    assert.equal(done.context.receipt, decision === "DECLINE" ? null : "ticket")
    assert.equal(notifications, processing ? 1 : 0)
  } finally {
    actor.stop()
  }
}
`,
  )
}

function checkTrajectories() {
  // Keep the v5 oracle and its dependency outside the packed v6 consumer.
  const legacy = join(stage, "legacy")
  execFileSync(process.execPath, [cli, "generate", legacySource, "--target", "v5", "-d", legacy], {
    cwd: stage,
    stdio: "inherit",
  })
  cpSync(
    realpathSync(join(root, "packages/statechart-compiler/node_modules/xstate-v5")),
    join(legacy, "node_modules/xstate"),
    { recursive: true },
  )
  writeFileSync(join(legacy, "runtime.mjs"), 'export { createActor, SimulatedClock } from "xstate"')
  const script = "compare-emitted-actors.mjs"
  copyFileSync(join(import.meta.dirname, script), join(consumer, script))
  const generated = join(consumer, "generated")
  execFileSync(process.execPath, [cli, "generate", standaloneSource, "-d", generated], {
    cwd: stage,
    stdio: "inherit",
  })
  const files = readdirSync(generated).filter((file) => file.endsWith(".machine.ts"))
  assert.equal(files.length, 11)
  writeFileSync(
    join(generated, "index.mts"),
    files.map((file) => `export * from "./${file}"`).join("\n"),
  )
  const entrypoint = "./generated/index.mts"
  // Exercise the same host implementations and negative type cases against both forms.
  writeFileSync(
    join(consumer, "generated-types.mts"),
    read(join(consumer, "types.mts")).replace(name, entrypoint),
  )
  checkTypes("generated-types.mts")
  writePaymentProbe()
  for (const entry of [name, entrypoint]) {
    execFileSync(process.execPath, ["payment.mjs", entry], { cwd: consumer, stdio: "inherit" })
    execFileSync(process.execPath, [script, entry], { cwd: consumer, stdio: "inherit" })
  }
}

try {
  checkGeneration()
  checkConsumer()
  checkChildren()
  checkTrajectories()
  console.log("emit-pkg regeneration, installed declarations and XState actors passed")
} finally {
  rmSync(stage, { recursive: true, force: true })
}
