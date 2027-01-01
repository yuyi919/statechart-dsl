import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { URI } from "langium"
import {
  ConfigurationRequest,
  createProtocolConnection,
  DidChangeConfigurationNotification,
  DidChangeTextDocumentNotification,
  DidChangeWorkspaceFoldersNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DocumentSymbolRequest,
  ExitNotification,
  InitializedNotification,
  InitializeRequest,
  PublishDiagnosticsNotification,
  RegistrationRequest,
  ShutdownRequest,
  type Diagnostic,
  type PublishDiagnosticsParams,
} from "vscode-languageserver/node"
import { expect, test, vi } from "vite-plus/test"
import { validateStatechartSource, type HostContract } from "../../src/index.js"

const source = `services { Audit }
machine Policy {
  actions { /*🧭*/ save(value: (number | string)[]) requires Audit }
  initial Ready
  final Ready
}`
const matching = {
  initial: "Ready",
  actions: { save: { input: [{ name: "value", type: "Array<string | number | string>" }] } },
} satisfies HostContract

async function expected(text: string, contract: HostContract) {
  const report = await validateStatechartSource(text, { contract })
  return report.diagnostics.map((d) => ({
    severity: d.severity === "error" ? 1 : 2,
    code: d.code,
    message: d.message,
    range: {
      start: { line: d.line - 1, character: d.column - 1 },
      end: { line: d.endLine - 1, character: d.endColumn - 1 },
    },
  }))
}

function eventually(check: () => void) {
  return vi.waitFor(check, { timeout: 5000, interval: 10 })
}

function start() {
  const root = mkdtempSync(join(import.meta.dirname, ".workspace-"))
  const folder = (name: string) => {
    const path = join(root, name)
    mkdirSync(path, { recursive: true })
    return { name, uri: URI.file(path).toString() }
  }
  const left = folder("root")
  const right = folder("root 邻")
  const file = (name: string) => URI.file(join(root, name)).toString()
  const child = spawn(process.execPath, [
    join(import.meta.dirname, "../../dist/language/main.mjs"),
    "--stdio",
  ])
  const closed = once(child, "close")
  const client = createProtocolConnection(child.stdout, child.stdin)
  const reports: PublishDiagnosticsParams[] = []
  const configurations = new Map<string, unknown>()
  const scopes: string[] = []
  const registrations = new Set<string>()
  client.onRequest(RegistrationRequest.type, ({ registrations: list }) => {
    for (const entry of list) registrations.add(entry.method)
  })
  client.onRequest(ConfigurationRequest.type, ({ items }) =>
    Promise.all(
      items.map(async ({ section, scopeUri }) => {
        if (section !== "statechart.hostContracts" || !scopeUri) return null
        scopes.push(scopeUri)
        const result = configurations.get(scopeUri)
        if (result instanceof Error) throw result
        return result ?? null
      }),
    ),
  )
  client.onNotification(PublishDiagnosticsNotification.type, (report) => {
    reports.push(report)
  })
  client.listen()
  const open = (uri: string, text = source) =>
    client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri, languageId: "statechart", text, version: 1 },
    })
  const change = (uri: string, version: number, text: string) =>
    client.sendNotification(DidChangeTextDocumentNotification.type, {
      textDocument: { uri, version },
      contentChanges: [{ text }],
    })
  const close = (uri: string) =>
    client.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri } })
  const refresh = () =>
    client.sendNotification(DidChangeConfigurationNotification.type, { settings: null })
  async function report(uri: string, version?: number) {
    await eventually(() => expect(reports.some((r) => r.uri === uri)).toBe(true))
    const result = reports.splice(
      reports.findIndex((r) => r.uri === uri),
      1,
    )[0]!
    if (version !== undefined) expect(result.version).toBe(version)
    return result.diagnostics
  }
  return {
    root,
    left,
    right,
    folder,
    file,
    reports,
    scopes,
    registrations,
    configurations,
    client,
    open,
    change,
    close,
    refresh,
    report,
    async initialize({ dynamicRegistration = true, multiRoot = true, configuration = true } = {}) {
      const initialized = await client.sendRequest(InitializeRequest.type, {
        processId: process.pid,
        rootUri: left.uri,
        capabilities: {
          workspace: {
            workspaceFolders: multiRoot,
            configuration,
            didChangeConfiguration: { dynamicRegistration },
          },
        },
        ...(multiRoot && { workspaceFolders: [left, right] }),
      })
      await client.sendNotification(InitializedNotification.type, {})
      return initialized.capabilities.workspace?.workspaceFolders
    },
    async stop() {
      try {
        await client.sendRequest(ShutdownRequest.type)
        await client.sendNotification(ExitNotification.type)
        expect(await closed).toEqual([0, null])
      } finally {
        client.dispose()
        if (child.exitCode === null) child.kill()
        rmSync(root, { recursive: true, force: true })
      }
    },
  }
}

function compact(diagnostics: Diagnostic[]) {
  return diagnostics.map(({ severity, code, message, range }) => ({
    severity,
    code,
    message,
    range,
  }))
}

test("the stdio LSP applies scoped contracts to live text and removes them on undo", async () => {
  const s = start()
  try {
    const one = s.file("root/policy.sc")
    const two = s.file("root 邻/policy.sc")
    const other = s.file("root/other.sc")
    const contract = { ...matching, allowedCapabilities: [], services: [], exact: true }
    s.configurations.set(s.left.uri, [{ file: "policy.sc", contract }])
    s.configurations.set(s.right.uri, [{ file: "policy.sc", contract: matching }])
    await s.initialize()
    await s.open(one)
    const issues = await expected(source, contract)
    expect(issues.map((d) => d.code)).toContain("host-capability")
    expect(compact(await s.report(one))).toEqual(issues)
    await s.open(two)
    expect(await s.report(two, 1)).toEqual([])
    await s.open(other, "machine Other { initial Ready final Ready }")
    expect(await s.report(other, 1)).toEqual([])
    expect(s.registrations).toContain("workspace/didChangeConfiguration")
    expect(s.registrations).not.toContain("workspace/didChangeWorkspaceFolders")

    const startColumn = source.split("\n")[2]!.indexOf("(number")
    const replaceType = (version: number, before: string, text: string) =>
      s.client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { uri: two, version },
        contentChanges: [
          {
            range: {
              start: { line: 2, character: startColumn },
              end: { line: 2, character: startColumn + before.length },
            },
            text,
          },
        ],
      })
    const original = "(number | string)[]"
    await replaceType(2, original, "boolean")
    const drift = await expected(source.replace(original, "boolean"), matching)
    expect(drift.map((d) => d.code)).toEqual(["host-slot"])
    expect(compact(await s.report(two, 2))).toEqual(drift)
    await replaceType(3, "boolean", original)
    expect(await s.report(two, 3)).toEqual([])
    expect(existsSync(join(s.root, "root 邻/policy.sc"))).toBe(false)
  } finally {
    await s.stop()
  }
}, 30000)

test("a bad setting is located without executing it or losing language diagnostics", async () => {
  const s = start()
  try {
    const uri = s.file("root/policy.sc")
    const script = join(s.root, "root/config.cjs")
    const marker = join(s.root, "executed")
    writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran")`)
    await s.initialize()
    const broken = "machine Policy { events { RUN(value: NoType) } }"
    await s.open(uri, broken)
    const language = await s.report(uri, 1)
    expect(language.map((d) => d.code)).toContain("unknown-type")
    const set = async (contract: unknown) => {
      s.configurations.set(s.left.uri, [{ file: "policy.sc", contract }])
      await s.refresh()
    }
    await set(script)
    const bad = await s.report(uri, 1)
    expect(bad.slice(0, language.length)).toEqual(language)
    expect(bad.at(-1)).toMatchObject({
      code: "host-contract-config",
      severity: 1,
      message: expect.stringContaining("statechart.hostContracts[0].contract"),
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    })
    expect(existsSync(marker)).toBe(false)
    await set({ initial: null })
    expect(await s.report(uri, 1)).toEqual(language)
    await s.change(uri, 2, "machine Policy {")
    const partial = await s.report(uri, 2)
    expect(partial.some((d) => d.severity === 1)).toBe(true)
    expect(partial.some((d) => String(d.code).startsWith("host-"))).toBe(false)
    await s.change(uri, 3, source)
    expect(compact(await s.report(uri, 3))).toEqual(await expected(source, { initial: null }))
    await set({ actions: { save: { input: [{ name: "value", type: 3 }] } } })
    expect(await s.report(uri, 3)).toMatchObject([
      {
        code: "host-contract-config",
        message: expect.stringContaining(
          "statechart.hostContracts[0].contract.actions.save.input[0].type",
        ),
      },
    ])
    const signature = { actions: { save: { success: "Array<" } } }
    await set(signature)
    const errors = await expected(source, signature)
    expect(errors.map((d) => d.code)).toContain("host-signature")
    expect(compact(await s.report(uri, 3))).toEqual(errors)
    s.configurations.delete(s.left.uri)
    await s.refresh()
    expect(await s.report(uri, 3)).toEqual([])
    const warning = "machine Account { ruleset score strategy max -> number { true => 1 } }"
    await s.change(uri, 4, warning)
    expect(await s.report(uri, 4)).toMatchObject([{ code: "max-without-fallback" }])
    const rulesets = { score: { returnType: "string" } }
    await set({ rulesets })
    expect(compact(await s.report(uri, 4))).toEqual(await expected(warning, { rulesets }))
  } finally {
    await s.stop()
  }
}, 30000)

test("folder removal, nested roots and close/reopen invalidate in-flight settings", async () => {
  const s = start()
  try {
    const nested = s.folder("root/nested")
    const uri = s.file("root/nested/policy.sc")
    const parent = { machineName: "Parent" }
    const child = { initial: null }
    s.configurations.set(s.left.uri, [{ file: "nested/policy.sc", contract: parent }])
    s.configurations.set(nested.uri, [{ file: "policy.sc", contract: child }])
    await s.initialize()
    await s.open(uri)
    expect(compact(await s.report(uri, 1))).toEqual(await expected(source, parent))
    const folders = (added: (typeof nested)[], removed: (typeof nested)[]) =>
      s.client.sendNotification(DidChangeWorkspaceFoldersNotification.type, {
        event: { added, removed },
      })
    await folders([nested], [])
    expect(compact(await s.report(uri, 1))).toEqual(await expected(source, child))
    await folders([], [nested])
    expect(compact(await s.report(uri, 1))).toEqual(await expected(source, parent))
    await folders([], [s.left])
    expect(await s.report(uri, 1)).toEqual([])

    let finish!: (value: unknown) => void
    s.configurations.set(
      nested.uri,
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    s.scopes.length = 0
    await folders([nested], [])
    await eventually(() => expect(s.scopes).toContain(nested.uri))
    await s.close(uri)
    expect(await s.report(uri)).toEqual([])
    s.configurations.set(nested.uri, [{ file: "policy.sc", contract: matching }])
    await s.refresh()
    await s.open(uri)
    expect(await s.report(uri, 1)).toEqual([])
    finish([{ file: "policy.sc", contract: child }])
    await s.client.sendRequest(DocumentSymbolRequest.type, { textDocument: { uri } })
    await s.change(uri, 2, source.replace("Ready", "Missing"))
    const reopened = await s.report(uri, 2)
    expect(reopened.some((d) => d.severity === 1)).toBe(true)
    expect(reopened.some((d) => d.code === "host-initial")).toBe(false)
  } finally {
    await s.stop()
  }
}, 30000)

test("slow configuration cannot stall requests or overwrite the latest build", async () => {
  const s = start()
  try {
    const uri = s.file("root/policy.sc")
    let finish!: (value: unknown) => void
    s.configurations.set(
      s.left.uri,
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    await s.initialize()
    await s.open(uri)
    await eventually(() => expect(s.scopes).toContain(s.left.uri))
    const symbols = await s.client.sendRequest(DocumentSymbolRequest.type, {
      textDocument: { uri },
    })
    expect(symbols?.length).toBeGreaterThan(0)
    const contract = { ...matching, services: [], exact: true }
    s.configurations.set(s.left.uri, [{ file: "policy.sc", contract }])
    const last = source.replace("number | string", "boolean")
    for (let i = 2; i < 11; i++) await s.change(uri, i, i % 2 ? source : "machine Policy {")
    await s.change(uri, 11, last)
    await s.refresh()
    await eventually(() => expect(s.reports.at(-1)?.version).toBe(11))
    expect(compact(s.reports.at(-1)!.diagnostics)).toEqual(await expected(last, contract))
    finish([{ file: "policy.sc", contract: { machineName: "Old" } }])
    await s.client.sendRequest(DocumentSymbolRequest.type, { textDocument: { uri } })
    await s.change(uri, 12, source)
    await eventually(() => expect(s.reports.at(-1)?.version).toBe(12))
    expect(compact(s.reports.at(-1)!.diagnostics)).toEqual(await expected(source, contract))
    expect(s.reports.flatMap((r) => r.diagnostics.map((d) => d.code))).not.toContain(
      "host-machine-name",
    )
  } finally {
    await s.stop()
  }
}, 30000)

test("a pull-only client needs no dynamic registrations and can still refresh contracts", async () => {
  const s = start()
  try {
    const uri = s.file("root/policy.sc")
    const contract = { initial: "Missing" }
    s.configurations.set(s.left.uri, [{ file: "policy.sc", contract }])
    const folders = await s.initialize({ dynamicRegistration: false })
    await s.open(uri)
    expect(compact(await s.report(uri, 1))).toEqual(await expected(source, contract))
    expect([...s.registrations]).toEqual([])
    expect(folders?.changeNotifications).toBe(true)
    s.configurations.clear()
    await s.refresh()
    expect(await s.report(uri, 1)).toEqual([])
  } finally {
    await s.stop()
  }
}, 30000)

test("self-contained admission matches the static API even with a workspace-only type", async () => {
  const s = start()
  try {
    const uri = s.file("root/policy.sc")
    writeFileSync(join(s.root, "root/types.sc"), "type T = string")
    await s.initialize({ multiRoot: false })
    const imported = "machine Policy { events { SEND(t: T) } }"
    await s.open(uri, imported)
    expect(await s.report(uri, 1)).toEqual([])
    s.configurations.set(s.left.uri, [{ file: "policy.sc", contract: {} }])
    await s.refresh()
    expect(compact(await s.report(uri, 1))).toEqual(await expected(imported, {}))
    await s.change(uri, 2, "")
    expect(compact(await s.report(uri, 2))).toEqual(await expected("", {}))
    const multiple = "machine A {} machine B {}"
    await s.change(uri, 3, multiple)
    expect(compact(await s.report(uri, 3))).toEqual(await expected(multiple, {}))
    s.configurations.clear()
    // An unscoped default cannot become a folder's contract.
    await s.client.sendNotification(DidChangeConfigurationNotification.type, {
      settings: { statechart: { hostContracts: [{ file: "policy.sc", contract: {} }] } },
    })
    expect(await s.report(uri, 3)).toEqual([])
    await s.change(uri, 4, imported)
    expect(await s.report(uri, 4)).toEqual([])
  } finally {
    await s.stop()
  }
}, 30000)

test("configuration request failure is visible and a later edit retries it", async () => {
  const s = start()
  try {
    const uri = s.file("root/policy.sc")
    s.configurations.set(s.left.uri, new Error("unavailable"))
    await s.initialize()
    await s.open(uri)
    expect(await s.report(uri, 1)).toMatchObject([{ code: "host-contract-config" }])
    s.configurations.clear()
    await s.change(uri, 2, source + "\n")
    expect(await s.report(uri, 2)).toEqual([])
  } finally {
    await s.stop()
  }
}, 30000)

test("clients without workspace configuration retain ordinary language diagnostics", async () => {
  const s = start()
  try {
    const uri = s.file("root/policy.sc")
    s.configurations.set(s.left.uri, [{ file: "policy.sc", contract: { initial: null } }])
    await s.initialize({ configuration: false })
    await s.open(uri)
    expect(await s.report(uri)).toEqual([])
    await s.change(uri, 2, "machine Policy { events { GO(n: Missing) } }")
    expect(await s.report(uri)).toMatchObject([{ code: "unknown-type" }])
    expect(s.scopes).toEqual([])
    expect([...s.registrations]).toEqual([])
  } finally {
    await s.stop()
  }
}, 30000)

test("offline scenarios stay out of the editor across roots, edits and late replies", async () => {
  const s = start()
  try {
    const one = s.file("root/policy.sc")
    const two = s.file("root 邻/policy.sc")
    const runtime = { scenarios: [{ initial: { allowedTargets: ["Other"] }, steps: [] }] }
    const model = "machine Gate { initial Idle state Idle {} }"
    expect((await expected(model, runtime)).map((d) => d.code)).toContain("host-protocol-target")
    let finish!: (value: unknown) => void
    s.configurations.set(
      s.left.uri,
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    s.configurations.set(s.right.uri, [{ file: "policy.sc", contract: matching }])
    await s.initialize()
    await s.open(one, model)
    await eventually(() => expect(s.scopes).toContain(s.left.uri))
    await s.open(two)
    expect(await s.report(two, 1)).toEqual([])
    s.configurations.set(s.left.uri, [{ file: "policy.sc", contract: runtime }])
    await s.refresh()
    expect(await s.report(one, 1)).toMatchObject([
      { code: "dead-end-state", severity: 2 },
      {
        code: "host-contract-config",
        message: expect.stringContaining("statechart.hostContracts[0].contract.scenarios"),
      },
    ])
    expect(await s.report(two, 1)).toEqual([])
    finish([{ file: "policy.sc", contract: { machineName: "Stale" } }])
    const changed = source.replace("(number | string)[]", "boolean")
    await s.change(two, 2, changed)
    expect(compact(await s.report(two, 2))).toEqual(await expected(changed, matching))
    await s.change(two, 3, source)
    expect(await s.report(two, 3)).toEqual([])
    s.configurations.set(s.left.uri, [{ file: "policy.sc", contract: { initial: "Idle" } }])
    await s.refresh()
    expect(compact(await s.report(one, 1))).toEqual(await expected(model, { initial: "Idle" }))
    expect(await s.report(two, 3)).toEqual([])
  } finally {
    await s.stop()
  }
}, 30000)
