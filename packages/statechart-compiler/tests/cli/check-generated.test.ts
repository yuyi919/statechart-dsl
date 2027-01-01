import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"

const cli = join(import.meta.dirname, "../../dist/cli/main.mjs")
const gate = "machine Gate { initial Closed final Closed }"
const lamp = "machine Lamp { initial On final On }"
const pkg = ["emit-pkg", "models", "--name", "@demo/model"]
const generate = ["generate", "models", "--mermaid", "--impl"]

function fixture(cleanup: (fn: () => void) => void) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "sc check-"))
  cleanup(() => rmSync(root, { recursive: true, force: true }))
  const out = join(root, "out")
  const file = (name: string) => join(out, name)
  const write = (name: string, text: string) => writeFileSync(file(name), text)
  const read = (name: string) => readFileSync(file(name), "utf8")
  const models = join(root, "models")
  mkdirSync(models)
  const source = join(models, "gate.sc")
  writeFileSync(source, gate)

  function run(args: string[], status?: number) {
    // Forbid all filesystem writes, including create-and-remove in a temporary directory.
    const checking = status !== undefined
    const flags = checking ? ["--permission", "--allow-fs-read=*"] : []
    const command = checking ? [...args, "--check"] : args
    const result = spawnSync(process.execPath, [...flags, cli, ...command, "-d", out], {
      cwd: root,
      encoding: "utf8",
      timeout: 15000,
    })
    expect(result.status, result.stderr || result.stdout || String(result.error)).toBe(status ?? 0)
    expect(result.stderr).not.toContain("Access to this API has been restricted")
    if (status === 0) expect(result.stdout).toContain("up to date")
    if (checking) expect(result.stdout).not.toContain("Generated")
    return result.stderr
  }
  return { run, source, models, out, file, write, read }
}

test("generate --check reports missing and byte-level drift, preserving editable implementations", ({
  onTestFinished,
}) => {
  const { run, out, file, write, read } = fixture(onTestFinished)
  const missing = run(generate, 2)
  for (const name of ["gate.machine.ts", "gate.mmd", "gate.impl.ts"]) {
    expect(missing).toContain("missing: " + file(name))
  }
  expect(existsSync(out)).toBe(false)
  run(generate)
  expect(readdirSync(out).sort()).toEqual(["gate.impl.ts", "gate.machine.ts", "gate.mmd"])
  const original = read("gate.machine.ts")
  write("gate.impl.ts", "// host implementation")
  run(generate, 0)
  write("gate.machine.ts", original.replaceAll("\n", "\r\n"))
  rmSync(file("gate.mmd"))
  const drift = run(generate, 2)
  expect(drift).toContain("modified: " + file("gate.machine.ts"))
  expect(drift).toContain("missing: " + file("gate.mmd"))
  expect(drift).not.toContain("gate.impl.ts")
  expect(read("gate.machine.ts")).toContain("\r\n")
  expect(existsSync(file("gate.mmd"))).toBe(false)
  run(generate)
  run(generate, 0)
  expect(read("gate.machine.ts")).toBe(original)
  expect(read("gate.impl.ts")).toBe("// host implementation")
}, 30000)

test("only a full module checks marked machine orphans, even after the last .sc is deleted", ({
  onTestFinished,
}) => {
  const { run, source, models, file, write, read } = fixture(onTestFinished)
  const sibling = join(models, "lamp.sc")
  writeFileSync(sibling, lamp)
  run(generate)
  write("host.machine.ts", "// manually written")
  write("host.mmd", "stateDiagram-v2\n    [*] --> Open\n")
  write("gate.impl.ts", "// host")
  write("gate.machine.ts", read("gate.machine.ts").replaceAll("\n", "\r\n"))
  run(["generate", "models/lamp.sc"], 0)
  writeFileSync(source, "machine Door { initial Open final Open }")
  const renamed = run(generate, 2)
  expect(renamed).toContain("missing: " + file("door.machine.ts"))
  expect(renamed).toContain("orphan: " + file("gate.machine.ts"))
  expect(renamed).not.toMatch(/lamp|host|gate\.impl|gate\.mmd/)
  rmSync(source)
  rmSync(sibling)
  const deleted = run(generate, 2)
  expect(deleted).toContain("orphan: " + file("lamp.machine.ts"))
  expect(deleted).toContain("orphan: " + file("gate.machine.ts"))
  expect(deleted).not.toMatch(/\.impl\.ts|\.mmd|host/)
  for (const name of ["gate", "lamp"]) rmSync(file(name + ".machine.ts"))
  run(generate, 0)
  expect(read("gate.impl.ts")).toBe("// host")
  expect(read("host.machine.ts")).toBe("// manually written")
  expect(run(pkg, 1)).toContain("No .sc files")
}, 30000)

test("a failed generation is distinct from drift and never reports partial results", ({
  onTestFinished,
}) => {
  const { run, source, models, out } = fixture(onTestFinished)
  writeFileSync(join(models, "z.sc"), "machine Bad { context { list: number[] } }")
  const error = run(generate, 1)
  expect(error).toMatch(/z\.sc:1: .*missing context default/)
  expect(error).not.toMatch(/missing:|modified:|orphan:/)
  expect(existsSync(out)).toBe(false)
  writeFileSync(source, "machine Invalid { initial Missing }")
  expect(run(pkg, 1)).toContain("Validation errors found:")
  expect(existsSync(out)).toBe(false)
}, 30000)

test("emit-pkg --check covers the stamp, both manifest states, and changed or deleted models", ({
  onTestFinished,
}) => {
  const { run, file, models, out, read, write } = fixture(onTestFinished)
  mkdirSync(out)
  expect(run(pkg, 2)).toContain("missing: " + file(".stateclause.json"))
  expect(readdirSync(out)).toEqual([])
  const sibling = join(models, "lamp.sc")
  writeFileSync(sibling, lamp)
  run(pkg)
  run(pkg, 0)
  const manifest = JSON.parse(read("package.json"))
  const exports = { ".": "./dist/index.mjs", "./package.json": "./package.json" }
  const packed = JSON.stringify({ ...manifest, exports }, null, 2) + "\n"
  write("package.json", packed)
  write("src/host.ts", "// host")
  write("src/effect.ts", "// host")
  run(pkg, 0)
  rmSync(sibling)
  const stale = run(pkg, 2)
  expect(stale).toContain("modified: " + file("src/index.ts"))
  expect(stale).toContain("modified: " + file(".stateclause.json"))
  expect(stale).not.toMatch(/orphan|host|package\.json/)
  run(pkg)
  run(pkg, 0)
  expect(read("package.json")).toBe(packed)
  expect(read("src/index.ts")).not.toContain("implementLamp")
  write("package.json", packed.replace("./dist/index.mjs", "./dist/wrong.mjs"))
  write("src/index.ts", read("src/index.ts").replaceAll("\n", "\r\n"))
  rmSync(file("tsconfig.json"))
  const edited = run(pkg, 2)
  expect(edited).toContain("modified: " + file("src/index.ts"))
  expect(edited).toContain("modified: " + file("package.json"))
  expect(edited).toContain("missing: " + file("tsconfig.json"))
  expect(read("src/host.ts")).toBe("// host")
  expect(read("src/effect.ts")).toBe("// host")
}, 45000)

test("only a known Effect inventory can identify stale package sources", ({ onTestFinished }) => {
  const { run, read, write, file } = fixture(onTestFinished)
  const effect = [...pkg, "--effect"]
  run(effect)
  run(effect, 0)
  const stamp = ".stateclause.json"
  const owned = JSON.parse(read(stamp))
  write("src/effect.ts", "// host edit")
  const stale = run(pkg, 2)
  expect(stale).toContain("orphan: " + file("src/core.ts"))
  expect(stale).toContain("orphan: " + file("src/rules.ts"))
  expect(stale).toContain("modified: " + file("src/effect.ts"))
  expect(stale).not.toContain("orphan: " + file("src/effect.ts"))
  expect(read("src/effect.ts")).toBe("// host edit")
  write(
    stamp,
    JSON.stringify({ ...owned, "../models/gate.sc": owned["src/core.ts"] }, null, 2) + "\n",
  )
  const untrusted = run(pkg, 2)
  expect(untrusted).toContain("modified: " + file(stamp))
  expect(untrusted).not.toMatch(/orphan|gate\.sc|core\.ts/)
  write(stamp, "{")
  expect(run(effect, 2)).toContain("modified: " + file(stamp))
}, 30000)

test("emit-pkg --check rejects linked source directories without following them", ({
  onTestFinished,
}) => {
  const { run, file, out, models } = fixture(onTestFinished)
  mkdirSync(out)
  symlinkSync(models, file("src"), "junction")
  expect(run(pkg, 1)).toContain("Expected a real directory: " + file("src"))
  expect(readdirSync(models)).toEqual(["gate.sc"])
}, 15000)

test("an invalid byte cannot stand in for a literal Unicode replacement character", ({
  onTestFinished,
}) => {
  const { run, source, file } = fixture(onTestFinished)
  const replacement = "\uFFFD"
  writeFileSync(source, `machine Gate { context { label: string = "${replacement}" } }`)
  run(generate)
  const path = file("gate.machine.ts")
  const bytes = readFileSync(path)
  const start = bytes.indexOf(replacement)
  expect(start).toBeGreaterThan(0)
  const damaged = Buffer.concat([
    bytes.subarray(0, start),
    Buffer.from([0xff]),
    bytes.subarray(start + Buffer.byteLength(replacement)),
  ])
  expect(damaged.toString()).toBe(bytes.toString())
  writeFileSync(path, damaged)
  expect(run(generate, 2)).toContain("modified: " + path)
}, 15000)

test("generate --check rejects colliding output names before reporting any drift", ({
  onTestFinished,
}) => {
  const { run, source, out } = fixture(onTestFinished)
  writeFileSync(source, "machine FooBar {} machine Foo_Bar {}")
  const failure = run(generate, 1)
  expect(failure).toMatch(/Multiple machines generate .*foo-bar\.machine\.ts/)
  expect(failure).not.toContain("missing:")
  expect(existsSync(out)).toBe(false)
}, 15000)
