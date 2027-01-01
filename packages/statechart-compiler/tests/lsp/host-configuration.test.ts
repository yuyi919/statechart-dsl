import { URI, EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { assert, expect, test } from "vite-plus/test"
import { createStatechartServices, type HostContract, type Model } from "../../src/index.js"
import { folderFor, readFolderContracts } from "../../src/lsp/configuration.js"
import { checkHostContract } from "../../src/runtime/contracts/host.js"

const file = "policy.sc"
const contract = {
  machineName: "Policy",
  initial: "Ready",
  allowedCapabilities: ["services", "actors", "guards", "delays", "actions"],
  services: ["Audit"],
  actions: {
    save: {
      kind: "action",
      name: "save",
      input: [{ name: "ids", type: "Array<string>" }],
      requirements: ["Audit"],
    },
  },
  guards: { ok: { optional: true, success: "boolean" } },
  actors: {
    load: { returnType: "Promise<number>", success: "number", failure: "never", requirements: [] },
  },
  delays: { retry: { input: [], kind: "delay" } },
  events: { SUBMIT: { amount: "number" } },
  input: { tag: "string" },
  rulesets: {
    allow: {
      returnType: "boolean",
      strategy: "first",
      hasWildcard: true,
      parameterType: null,
      eventDomain: null,
      optionalEvent: false,
    },
  },
  exact: true,
} satisfies HostContract

test("folder JSON reaches the same admission check, including all slot groups", async () => {
  const { files, errors } = readFolderContracts(JSON.parse(JSON.stringify([{ file, contract }])))
  expect(errors).toEqual([])
  const entry = files.get(file)
  expect(entry).toEqual(contract)
  assert(entry && typeof entry !== "string")
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const doc = await parseHelper<Model>(Statechart)(
    `services { Audit }
machine Policy {
  input { tag: string }
  events { SUBMIT(amount: number) }
  actions { save(ids: string[]) requires Audit }
  guards { ok { true } }
  actors { load: Promise<number> }
  delays { retry }
  ruleset allow { _ => true }
  initial Ready
  final Ready
}`,
    { validation: true },
  )
  expect(doc.diagnostics).toEqual([])
  expect(checkHostContract(doc.parseResult.value, entry, Statechart.parser.LangiumParser)).toEqual(
    [],
  )
})

test.each([
  [null, "contract"],
  [[], "contract"],
  [{ exact: "yes" }, ".exact"],
  [{ init: null }, ".init"],
  [{ allowedCapabilities: ["actions", "typo"] }, ".allowedCapabilities[1]"],
  [{ services: [null] }, ".services[0]"],
  [{ events: { GO: [] } }, ".events.GO"],
  [{ input: { a: false } }, ".input.a"],
  [{ guards: { ok: { optional: {} } } }, ".guards.ok.optional"],
  [{ actions: { save: { kind: "guard" } } }, ".actions.save.kind"],
  [{ actions: { save: { input: [{ type: "string" }] } } }, ".actions.save.input[0].name"],
  [{ actors: { load: { failure: null } } }, ".actors.load.failure"],
  [{ delays: { t: { requirements: [] } } }, ".delays.t.requirements"],
  [{ rulesets: { allow: { strategy: "first" } } }, ".rulesets.allow.returnType"],
  [
    { rulesets: { allow: { strategy: "none", returnType: "boolean" } } },
    ".rulesets.allow.strategy",
  ],
  [JSON.parse('{"__proto__":{"exact":true}}'), ".__proto__"],
])("invalid JSON shape reports %s at %s without disabling another binding", (bad, path) => {
  const { files, errors } = readFolderContracts([
    { file: "ok.sc", contract },
    { file, contract: bad },
  ])
  expect(errors).toEqual([])
  expect(files.get("ok.sc")).toBe(contract)
  expect(files.get(file)).toContain("statechart.hostContracts[1].contract")
  expect(files.get(file)).toContain(path)
})

test.each([
  "",
  "../outer.sc",
  "x/../a.sc",
  "./a.sc",
  "/a.sc",
  "C:/a.sc",
  "x\\a.sc",
  "**/*.sc",
  "other.js",
  "dir//a.sc",
])("rejects a non-literal or non-relative selector %s", (file) => {
  const { files, errors } = readFolderContracts([{ file, contract }])
  expect(files.size).toBe(0)
  expect(errors).toEqual([expect.stringContaining("statechart.hostContracts[0].file")])
})

test("unknown and duplicate keys cannot override a valid contract", () => {
  expect(readFolderContracts(null)).toEqual({ errors: [], files: new Map() })
  expect(readFolderContracts({ file }).errors).toEqual([
    expect.stringContaining("statechart.hostContracts"),
  ])
  expect(readFolderContracts([{ file, contract, extra: true }]).files.get(file)).toContain(
    "[0].extra",
  )
  expect(
    readFolderContracts([
      { file, contract },
      { file, contract: {} },
    ]).files.get(file),
  ).toContain("[1].file")
  expect(readFolderContracts([{ file, contract: {} }]).files.get(file)).toEqual({})
})

test("folder matching uses decoded path boundaries and authority, never a URI prefix alone", () => {
  const roots = [URI.parse("file:///a%20b/dir/"), URI.parse("file:///a%20b")]
  const select = (uri: string) => folderFor(URI.parse(uri), roots)
  expect(select("file:///a%20b/dir/%E9%97%A8.sc")).toEqual({
    scopeUri: roots[0]!.toString(),
    file: "门.sc",
  })
  expect(select("file:///a%20b/dir2/policy.sc")?.file).toBe("dir2/policy.sc")
  expect(select("file:///a%20bb/dir/policy.sc")).toBeUndefined()
  expect(select("file://other/a%20b/policy.sc")).toBeUndefined()
  expect(select("untitled:///a%20b/policy.sc")).toBeUndefined()
  expect(select("file:///a%20b/policy.sc?version=1")).toBeUndefined()
})

test("offline scenarios are explicitly excluded from static bindings, including empty arrays", () => {
  for (const scenarios of [[], [{ steps: [] }]]) {
    const { files, errors } = readFolderContracts([
      { file, contract: { ...contract, scenarios } },
      { file: "ok.sc", contract },
    ])
    expect(errors).toEqual([])
    expect(files.get(file)).toContain("statechart.hostContracts[0].contract.scenarios")
    expect(files.get(file)).toContain("validateStatechartSource")
    expect(files.get("ok.sc")).toBe(contract)
  }
})
