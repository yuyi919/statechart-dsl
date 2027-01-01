import { assert, expect, test } from "vite-plus/test"
import { createActor } from "xstate"
import * as browser from "../../src/browser.js"
import * as node from "../../src/index.js"
import type { HostContract } from "../../src/browser.js"

const source = `services { Audit Billing }
error Declined
error Offline
machine Policy {
  events { GO }
  actions { save(value: (number | string)[], note: { ref: string, ok?: boolean }) requires Audit }
  guards { save(n: number) { n > 0 } }
  actors { read(key: string): Promise<(string | number)[]> fails Declined | Offline requires Billing, Audit }
  actors { ping: boolean }
  delays { retry }
  initial Ready
  state Ready { on GO -> Done }
  final Done
}`
const input = [
  { name: "value", type: "Array<string | (number | string)>" },
  { name: "note", type: "{ok?:boolean; ref: (string)}" },
]
const contract = {
  initial: "Ready",
  services: ["Billing", "Audit"],
  actions: { save: { input, success: "(void)", requirements: ["Audit"] } },
  guards: {
    save: { input: [{ name: "n", type: "number" }], success: "(boolean)", optional: true },
  },
  actors: {
    read: {
      input: [{ name: "key", type: "string" }],
      returnType: "Promise<Array<number | string>>",
      success: "(number | string)[]",
      failure: "(Offline | Declined)",
      requirements: ["Audit", "Billing"],
    },
    ping: { input: [], failure: "(never)", requirements: [] },
  },
  delays: { retry: { input: [], success: "number" } },
  exact: true,
} satisfies HostContract

function validate(contract: HostContract, candidate = source) {
  return browser.validateStatechartSource(candidate, { contract })
}

function at(source: string, line: number, token: string) {
  const column = source.split("\n")[line - 1]!.indexOf(token) + 1
  expect(column).toBeGreaterThan(0)
  return { line, column, endLine: line, endColumn: column + token.length }
}

test("slot signatures use outline conventions, positional input and structural type equality", async () => {
  const original = await browser.outlineStatechartSource(source)
  assert(original.ok, JSON.stringify(original.diagnostics))
  const options = { contract: JSON.parse(JSON.stringify(contract)) as node.HostContract }
  expect(await node.outlineStatechartSource(source, options)).toEqual(original)
  const roundTrip: HostContract = {
    initial: original.machines[0]!.initial,
    services: original.services!,
  }
  for (const slot of original.machines[0]!.contracts!.slots) {
    assert(slot.kind !== "child")
    const group = `${slot.kind}s`
    expect((await validate({ ...roundTrip, [group]: { [slot.name]: slot } })).ok).toBe(true)
  }
  const result = await browser.loadLiveMachine(source, {
    contract,
    actions: { save() {} },
    actors: { read: async () => [], ping: async () => true },
    delays: { retry: () => 1 },
  })
  assert(result.ok, JSON.stringify(result.diagnostics))
  expect(result.bundle.contracts).toEqual(original.machines[0]!.contracts)
})

test("exact closes only explicitly provided groups and never mistakes inherited keys for slots", async () => {
  const empty = { actions: {}, guards: {}, actors: {}, delays: {}, services: [] }
  for (const options of [
    {},
    { exact: true, events: { GO: {} } },
    empty,
    { actors: { ping: {} } },
  ]) {
    expect((await validate(options)).ok).toBe(true)
  }
  const report = await validate({ ...empty, exact: true })
  expect(report.errorCount).toBe(7)
  for (const [path, line, token] of [
    ["actions.save", 6, "save"],
    ["guards.save", 7, "save"],
    ["actors.read", 8, "read"],
    ["actors.ping", 9, "ping"],
    ["delays.retry", 10, "retry"],
    ["services.Audit", 1, "Audit"],
    ["services.Billing", 1, "Billing"],
  ] as const) {
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: path.startsWith("services") ? "host-service" : "host-slot",
        severity: "error",
        message: expect.stringContaining(path),
        ...at(source, line, token),
      }),
    )
  }
  expect((await validate({ exact: true, guards: { save: {} } })).ok).toBe(true)
  const names = "machine M { actions { constructor toString __proto__ } initial A final A }"
  expect((await validate({ actions: {}, exact: true }, names)).errorCount).toBe(3)
  expect(
    (
      await validate(
        { actions: { constructor: {}, toString: {}, ["__proto__"]: {} }, exact: true },
        names,
      )
    ).ok,
  ).toBe(true)
})

test("slot, service and initial drift identify the offending token or the owning declaration", async () => {
  for (const [expected, code, path, line, token] of [
    [{ initial: "Done" }, "host-initial", "initial", 11, "Ready"],
    [{ services: ["Missing"] }, "host-service", "services.Missing", 4, "Policy"],
    [{ actions: { missing: {} } }, "host-slot", "actions.missing", 4, "Policy"],
    [{ actors: { retry: {} } }, "host-slot", "actors.retry", 10, "retry"],
    [{ actions: { save: { name: "other" } } }, "host-slot", "actions.save.name", 6, "save"],
    [{ actions: { save: { input: [] } } }, "host-slot", "actions.save.input[0]", 6, "value"],
    [
      { actions: { save: { input: input.toReversed() } } },
      "host-slot",
      "actions.save.input[0].name",
      6,
      "value",
    ],
    [
      { actions: { save: { input: [...input, { name: "extra", type: "number" }] } } },
      "host-slot",
      "actions.save.input[2]",
      6,
      "save",
    ],
    [
      { guards: { save: { input: [{ name: "n", type: "string" }] } } },
      "host-slot",
      "guards.save.input[0].type",
      7,
      "number",
    ],
    [{ guards: { save: { optional: false } } }, "host-slot", "guards.save.optional", 7, "save"],
    [{ guards: { save: { success: "number" } } }, "host-slot", "guards.save.success", 7, "save"],
    [{ actions: { save: { success: "boolean" } } }, "host-slot", "actions.save.success", 6, "save"],
    [
      { delays: { retry: { success: "boolean" } } },
      "host-slot",
      "delays.retry.success",
      10,
      "retry",
    ],
    [
      { actors: { read: { returnType: "(string|number)[]" } } },
      "host-slot",
      "actors.read.returnType",
      8,
      "Promise<(string | number)[]>",
    ],
    [
      { actors: { read: { success: "string" } } },
      "host-slot",
      "actors.read.success",
      8,
      "Promise<(string | number)[]>",
    ],
    [
      { actors: { read: { failure: "never" } } },
      "host-slot",
      "actors.read.failure",
      8,
      "Declined | Offline",
    ],
    [{ actors: { ping: { failure: "unknown" } } }, "host-slot", "actors.ping.failure", 9, "ping"],
    [
      { actors: { read: { requirements: ["Billing"] } } },
      "host-service",
      "actors.read.requirements.Audit",
      8,
      "Audit",
    ],
    [
      { actions: { save: { requirements: [] } } },
      "host-service",
      "actions.save.requirements.Audit",
      6,
      "Audit",
    ],
    [
      { actions: { save: { requirements: ["Audit", "Billing"] } } },
      "host-service",
      "actions.save.requirements.Billing",
      6,
      "save",
    ],
    [
      { actions: { save: { requirements: ["Audit", "Audit"] } } },
      "host-service",
      "actions.save.requirements.Audit",
      6,
      "save",
    ],
  ] as const satisfies readonly [HostContract, string, string, number, string][]) {
    const report = await validate(expected)
    expect(report.diagnostics, path).toContainEqual(
      expect.objectContaining({
        code,
        severity: "error",
        message: expect.stringContaining(path),
        ...at(source, line, token),
      }),
    )
  }
})

test("a slot copied from a different group cannot satisfy a same-named declaration", async () => {
  const expected = JSON.parse('{"actions":{"save":{"kind":"guard","name":"save"}}}') as HostContract
  const report = await validate(expected)
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "host-slot",
      message: expect.stringContaining("actions.save.kind"),
      ...at(source, 6, "save"),
    }),
  )
})

test("every malformed signature gets a path, including absent slots and extra parameters", async () => {
  const report = await validate({
    actions: { absent: { input: [{ name: "x", type: "number @" }] } },
    actors: {
      ping: { input: [{ name: "n", type: "string|" }], failure: "Error|", returnType: "Promise<" },
    },
    guards: { save: { success: "boolean @" } },
  })
  const errors = report.diagnostics.filter((issue) => issue.code === "host-signature")
  expect(errors).toHaveLength(5)
  for (const path of [
    "actions.absent.input[0].type",
    "actors.ping.input[0].type",
    "actors.ping.failure",
    "actors.ping.returnType",
    "guards.save.success",
  ]) {
    expect(errors).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining(path) }),
    )
  }
})

test("initial checks only the root declaration, including a machine without states", async () => {
  const policy = "machine M { ruleset policy -> boolean { _ => true } }"
  expect((await validate({ initial: null }, policy)).ok).toBe(true)
  expect((await validate({ initial: "Ready" }, policy)).diagnostics).toContainEqual(
    expect.objectContaining({
      code: "host-initial",
      ...at(policy, 1, "M"),
    }),
  )
  expect((await validate({ initial: null })).ok).toBe(false)
  const nested = "machine M { initial Outer state Outer { initial Ready final Ready } }"
  expect((await validate({ initial: "Outer" }, nested)).ok).toBe(true)
  expect((await validate({ initial: "Ready" }, nested)).ok).toBe(false)
})

test("an independent capability ceiling checks nested uses, including literal timers", async () => {
  const nested = `services { Audit }
machine Timed {
  events { GO }
  internalEvents { NEXT }
  emitted { Saved }
  actions { save requires Audit }
  guards { allowed }
  actors { read: number }
  delays { wait }
  context { n: number = 1 }
  initial Ready
  state Ready {
    initial Inner
    state Inner {
      entry raise NEXT
      exit emit Saved
      on GO [guard allowed] -> Inner assign { n = 2 } / save
      after 1s -> Inner
      invoke read {}
    }
  }
}`
  const allowedCapabilities = [
    "actions",
    "guards",
    "actors",
    "delays",
    "services",
    "context",
    "internalEvents",
    "emitted",
    "entry",
    "raise",
    "exit",
    "emit",
    "assign",
    "timers",
    "invoke",
  ] as const
  const accepted = await validate({ allowedCapabilities, exact: true }, nested)
  assert(accepted.ok, JSON.stringify(accepted.diagnostics))
  const denied = await validate({ allowedCapabilities: [] }, nested)
  for (const key of allowedCapabilities) {
    expect(denied.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "host-capability",
        message: expect.stringContaining(`allowedCapabilities.${key}`),
      }),
    )
  }
  for (const timer of ["after 1s", "timeout wait"]) {
    const result = await validate(
      {
        allowedCapabilities: allowedCapabilities.filter((feature) => feature !== "timers"),
      },
      nested.replace("after 1s", timer),
    )
    expect(result.errorCount).toBe(1)
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "host-capability", line: 18, column: 7 }),
    )
  }
  expect((await validate({ allowedCapabilities: [] }, "machine M { initial A final A }")).ok).toBe(
    true,
  )
})

test("structural capabilities can be allowed individually", async () => {
  for (const [key, body, name] of [
    [
      "history",
      "initial Flow state Flow { initial Ready state Ready {} history shallow Last -> Ready }",
      "Last",
    ],
    ["parallel", "initial Flow parallel Flow { region First { initial Done final Done } }", "Flow"],
    [
      "choice",
      "ruleset selected -> boolean { _ => true } initial Decide choice Decide { match selected { _ => Done } } final Done",
      "Decide",
    ],
  ] as const) {
    const model = `machine M { ${body} }`
    const accepted = await validate({ allowedCapabilities: [key] }, model)
    assert(accepted.ok, JSON.stringify(accepted.diagnostics))
    const rejected = await validate({ allowedCapabilities: [] }, model)
    const column = model.lastIndexOf(name) + 1
    expect(rejected.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "host-capability",
        message: expect.stringContaining(`allowedCapabilities.${key}`),
        line: 1,
        column,
        endLine: 1,
        endColumn: column + name.length,
      }),
    )
  }
})

test("all entry points reject before touching bindings and preserve the running version", async () => {
  const original = `services { Audit }
machine Gate {
  events { GO }
  actions { save }
  initial Ready
  state Ready { on GO -> Done / save }
  final Done
}`
  const candidates = [
    [original.replace("actions { save", "actions { save requires Audit"), "host-service"],
    [original.replace("actions { save", "actions { save extra"), "host-slot"],
    [original.replace("initial Ready", "initial Done"), "host-initial"],
    [original.replace("on GO", "after 1s -> Done on GO"), "host-capability"],
  ] as const
  for (const api of [node, browser]) {
    let reads = 0
    let calls = 0
    const options = {
      contract: {
        actions: { save: { requirements: [] } },
        initial: "Ready",
        allowedCapabilities: ["actions", "services"],
        exact: true,
      } satisfies HostContract,
      get actions() {
        reads++
        return {
          save() {
            calls++
          },
        }
      },
    }
    const store = api.createLiveMachineStore(options)
    const first = await store.apply(original)
    const second = await store.apply(original)
    assert(first.ok && second.ok)
    const actor = createActor(second.machine).start()
    reads = 0
    for (const [candidate, code] of candidates) {
      const report = await api.validateStatechartSource(candidate, options)
      const outline = await api.outlineStatechartSource(candidate, options)
      const live = await api.loadLiveMachine(candidate, options)
      const update = await store.apply(candidate)
      expect(reads).toBe(0)
      expect(calls).toBe(0)
      assert(!report.ok && !outline.ok && !live.ok && !update.ok)
      expect(outline.machines[0]?.contracts).toBeUndefined()
      expect(report.diagnostics).toContainEqual(expect.objectContaining({ code }))
      for (const result of [outline, live, update])
        expect(result.diagnostics).toEqual(report.diagnostics)
      expect(store.snapshot()).toMatchObject({
        version: 2,
        historyDepth: 1,
        lastDiagnostics: report.diagnostics,
      })
      expect(store.getCurrent()).toBe(second.bundle)
    }
    actor.send({ type: "GO" })
    expect(actor.getSnapshot().value).toBe("Done")
    expect(calls).toBe(1)
    actor.stop()
    expect(store.rollback()).toBe(first.bundle)
    const next = await store.apply(original)
    assert(next.ok)
    expect(next.bundle.version).toBe(3)
  }
})
