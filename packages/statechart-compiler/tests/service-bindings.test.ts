import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { readServiceBindings } from "../src/cli/service-bindings.js"

const gateway = { module: "@business/services", export: "PaymentGateway", version: "1.0.0" }

function fixture(cleanup: (fn: () => void) => void) {
  const directory = mkdtempSync(join(tmpdir(), "service-bindings-"))
  cleanup(() => rmSync(directory, { force: true, recursive: true }))
  const file = join(directory, "stateclause.module.json")
  return {
    file,
    configure: (config: unknown) => writeFileSync(file, JSON.stringify(config)),
    read: (...names: string[]) => readServiceBindings(directory, names, "generated"),
  }
}

test("only required services become bindings and peers, preserving aliases", ({
  onTestFinished,
}) => {
  const { configure, read } = fixture(onTestFinished)
  expect(read()).toEqual({ bindings: new Map(), peerDependencies: {} })
  const audit = { ...gateway, export: "Audit" }
  configure({
    future: true,
    services: {
      Checkout: { ...gateway, kind: "value" },
      Audit: audit,
      Unused: { ...gateway, module: "unused" },
    },
  })
  const result = read("Checkout", "Audit", "Checkout")
  expect([...result.bindings]).toEqual([
    ["Checkout", gateway],
    ["Audit", audit],
  ])
  expect(result.peerDependencies).toEqual({ "@business/services": "1.0.0" })
})

test("missing services and invalid config identify the file and field", ({ onTestFinished }) => {
  const { file, configure, read } = fixture(onTestFinished)
  expect(() => read("Gateway")).toThrow(file + ": services.Gateway")
  configure({ services: {} })
  expect(() => read("constructor")).toThrow(file + ": services.constructor")
  configure({ services: [] })
  expect(() => read()).toThrow(file + ": services")
  configure(null)
  expect(() => read()).toThrow(file)
  writeFileSync(file, "{")
  expect(() => read()).toThrow(file)
})

test("reject unsafe imports, conflicting peers and non-value exports", ({ onTestFinished }) => {
  const { file, configure, read } = fixture(onTestFinished)
  for (const [field, invalid] of Object.entries({
    module: [
      "../host",
      "/host",
      "host/detail",
      "fs",
      "node:fs",
      "xstate",
      "effect",
      "@xstate/effect",
      "generated",
      'host"; throw 1',
      "a".repeat(215),
    ],
    export: ["", "a.b", "a as b", 'a"; throw 1'],
    kind: ["type", null],
    version: [null, "file:../host", "npm:alias", "*", "1.2", "1.02.3", "1.2.3-00", "1.2.3;evil"],
  })) {
    for (const value of invalid) {
      configure({ services: { Gateway: { ...gateway, [field]: value } } })
      expect(() => read("Gateway"), String(value)).toThrow(file + ": services.Gateway." + field)
    }
  }
  configure({ services: { A: gateway, B: { ...gateway, version: "2.0.0" } } })
  expect(() => read("A", "B")).toThrow(file + ": services.B.version")
})

test("accept bare npm packages and SemVer peer specifiers", ({ onTestFinished }) => {
  const { configure, read } = fixture(onTestFinished)
  for (const version of ["^1.0.0", "~0.0.1", "1.2.3-beta.1+build.2"]) {
    configure({ services: { Gateway: { ...gateway, module: "host", version } } })
    expect(read("Gateway").peerDependencies).toEqual({ host: version })
  }
})
