import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect, test } from "vite-plus/test"
import { outlineStatechartSource, type MachineOutline } from "../src/browser.js"

const root = resolve(import.meta.dirname, "../../..")
function outline(dir: string) {
  const stdout = execFileSync(
    process.execPath,
    [
      "--disallow-code-generation-from-strings",
      "packages/statechart-compiler/dist/cli/main.mjs",
      "outline",
      "examples/models/" + dir,
      "--json",
    ],
    { cwd: root, encoding: "utf8" },
  )
  const report = JSON.parse(stdout) as { ok: boolean; files: { machines: MachineOutline[] }[] }
  expect(report.ok).toBe(true)
  return report.files.flatMap((f) => f.machines)
}

test("slot contracts survive directory CLI and browser outline without replacing the structure or name lists", async () => {
  const cli = outline("effect-checkout")
  const source = readFileSync(resolve(root, "examples/models/effect-checkout/checkout.sc"), "utf8")
  const browser = await outlineStatechartSource(source)
  expect(browser.diagnostics).toEqual([])
  expect(browser.services).toEqual(["PaymentGateway", "Standby", "Audit"])
  const [payment, cart] = browser.machines
  expect(payment?.actors).toEqual(["charge"])
  expect(payment?.actions).toEqual(["record"])
  expect(payment?.contracts).toEqual({
    input: [{ name: "id", type: "string" }],
    output: "string",
    events: [],
    internalEvents: [],
    emitted: [],
    slots: [
      {
        kind: "action",
        name: "record",
        input: [{ name: "error", type: "unknown" }],
        success: "void",
        requirements: [],
      },
      {
        kind: "actor",
        name: "charge",
        input: [{ name: "id", type: "string" }],
        returnType: "Promise<string>",
        success: "string",
        failure: "PaymentDeclined",
        requirements: ["PaymentGateway", "Standby"],
      },
    ],
  })
  expect(cart?.contracts?.slots).toEqual([
    { kind: "action", name: "log", input: [], success: "void", requirements: ["Audit"] },
    ...["primary", "backup"].map((name) => ({
      kind: "child",
      name,
      machine: "PaymentFlow",
      input: [{ name: "id", type: "string" }],
      success: "string",
    })),
  ])
  for (const machine of browser.machines) {
    expect(cli.find((m) => m.name === machine.name)).toEqual(machine)
    expect(machine.structure).toMatchObject({
      effectsExecuted: false,
      dataOnly: false,
      definition: null,
    })
    expect(machine.structure).not.toHaveProperty("contracts")
  }
  const lookup = cli.find((m) => m.name === "Lookup")!
  expect(lookup.contracts?.slots).toMatchObject([
    {
      name: "query",
      success: "Result<Option<string>, Timeout>",
      failure: "never",
      requirements: [],
    },
  ])
  expect(lookup.rulesets[0]?.returnType).toBe("Result<Option<string>, Timeout>")
}, 15000)

test("contracts preserve declaration order, nested types, default failure and service upper bounds", async () => {
  const report = await outlineStatechartSource(`services { Cache }
    type AsyncName = Promise<string>
    machine M {
      events { GO(id:string) }
      internalEvents { NEXT }
      emitted { Seen(id:string) }
      guards { ready(amount:number) }
      delays { wait }
      actors { get(x:{ note?:string }): Promise<number> fails unknown requires Cache
        plain: boolean wrapped: (Promise<(number | null)[]>) aliased: AsyncName }
      initial A state A { on GO [ready(1)] / emit Seen(event.id), raise NEXT on NEXT -> B after wait -> B }
      final B
    }`)
  expect(report.diagnostics).toEqual([])
  const m = report.machines[0]!
  const id = [{ name: "id", type: "string" }]
  expect(m.contracts).toMatchObject({
    input: [],
    output: null,
    events: [{ name: "GO", input: id }],
    internalEvents: [{ name: "NEXT", input: [] }],
    emitted: [{ name: "Seen", input: id }],
    slots: [
      {
        kind: "guard",
        name: "ready",
        input: [{ name: "amount", type: "number" }],
        success: "boolean",
      },
      { kind: "delay", name: "wait", input: [], success: "number" },
      {
        kind: "actor",
        name: "get",
        input: [{ name: "x", type: "{ note?: string }" }],
        failure: "unknown",
        success: "number",
        requirements: ["Cache"],
      },
      { kind: "actor", name: "plain", success: "boolean", failure: "never", requirements: [] },
      { kind: "actor", name: "wrapped", success: "(number | null)[]" },
      { kind: "actor", name: "aliased", returnType: "AsyncName", success: "Awaited<AsyncName>" },
    ],
  })
  const slots = m.contracts!.slots
  for (const part of [m.contracts, slots, slots[2], slots[2]?.input, slots[2]?.input[0]])
    expect(Object.isFrozen(part)).toBe(true)
  expect(Object.isFrozen(slots[2]?.kind === "actor" ? slots[2].requirements : [])).toBe(true)
  expect(m.events).toEqual(["GO"])
  expect(m.delays).toEqual(["wait"])
})

test("one child slot per alias even when used twice across files", () => {
  const game = outline("werewolf").find((m) => m.name === "WerewolfGame")!
  expect(game.contracts?.slots.filter((s) => s.kind === "child")).toHaveLength(4)
  expect(game.contracts?.slots.filter((s) => s.name === "speech")).toMatchObject([
    {
      kind: "child",
      machine: "SpeechPhase",
      success: "SpeechReply",
      input: expect.arrayContaining([{ name: "current", type: "MaybeSeat" }]),
    },
  ])
}, 15000)

test("missing and incomplete input produce diagnostics without claiming validated contracts", async () => {
  for (const source of [
    "machine M { actors { broken: } }",
    "machine M {initial S state S {invoke job: Missing {onDone -> S}}}",
  ]) {
    const report = await outlineStatechartSource(source)
    expect(report.ok).toBe(false)
    expect(report.machines[0]).not.toHaveProperty("contracts")
    expect(report.machines[0]?.structure).toMatchObject({ effectsExecuted: false, dataOnly: false })
  }
})
