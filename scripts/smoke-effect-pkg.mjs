import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"
import ts from "ts-compiler"

const root = resolve(import.meta.dirname, "..")
const fixtures = join(import.meta.dirname, "effect-pkg")
const experiment = join(root, "experiments/xstate-v6")
const read = (path) => readFileSync(path, "utf8")
const {
  dependencies: { xstate, effect, "@xstate/effect": adapter },
  devDependencies,
} = JSON.parse(read(join(experiment, "package.json")))
const pnpm = process.env.npm_execpath ?? "pnpm"
const store = execFileSync(pnpm, ["store", "path"], { cwd: root, encoding: "utf8" }).trim()
const stage = mkdtempSync(join(realpathSync(tmpdir()), "stateclause effect-"))
const output = join(stage, "checkout")
const host = "@example/services"
const name = "@example/checkout"

function run(cwd, command, ...args) {
  execFileSync(command, args, { cwd, stdio: "inherit", timeout: 90000 })
}

function install(cwd, overrides = "") {
  writeFileSync(
    join(cwd, "pnpm-workspace.yaml"),
    read(join(experiment, "pnpm-workspace.yaml")) + overrides,
  )
  run(
    cwd,
    pnpm,
    "install",
    process.argv.includes("--offline") ? "--offline" : "--prefer-offline",
    "--store-dir",
    store,
    "--package-import-method=copy",
    "--strict-peer-dependencies",
    "--ignore-scripts",
    "--no-frozen-lockfile",
  )
}

function compile(cwd, ...args) {
  run(
    cwd,
    process.execPath,
    join(root, "node_modules/typescript/bin/tsc"),
    "--strict",
    "--module",
    "NodeNext",
    "--target",
    "ES2024",
    ...args,
  )
}

function buildHost() {
  const cwd = join(stage, "services")
  mkdirSync(cwd)
  const manifest = {
    name: host,
    version: "1.0.0",
    type: "module",
    files: ["dist"],
    exports: "./dist/host.mjs",
    peerDependencies: { effect },
    devDependencies: { effect },
  }
  writeFileSync(join(cwd, "package.json"), JSON.stringify(manifest))
  copyFileSync(join(fixtures, "host.mts.txt"), join(cwd, "host.mts"))
  install(cwd)
  compile(cwd, "--declaration", "--outDir", "dist", "host.mts")
  run(cwd, pnpm, "--silent", "pack", "--out", join(stage, "services.tgz"))
}

function snapshot() {
  const files = [
    ".stateclause.json",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    ...readdirSync(join(output, "src")).map((file) => "src/" + file),
  ]
  return Object.fromEntries(files.map((file) => [file, read(join(output, file))]))
}

function buildCheckout() {
  const source = join(stage, "module")
  mkdirSync(source)
  for (const file of ["checkout.sc", "lookup.sc"])
    copyFileSync(join(fixtures, file), join(source, file))
  const services = Object.fromEntries(
    ["PaymentGateway", "Standby", "Audit", "NotUsed"].map((key) => [
      key,
      { module: host, version: "1.0.0", export: key === "PaymentGateway" ? "Gateway" : key },
    ]),
  )
  writeFileSync(join(source, "stateclause.module.json"), JSON.stringify({ services }))
  const emit = () =>
    run(
      stage,
      process.execPath,
      join(root, "packages/statechart-compiler/dist/cli/main.mjs"),
      "emit-pkg",
      source,
      "-d",
      output,
      "--name",
      name,
      "--effect",
    )
  emit()
  const before = snapshot()
  emit()
  assert.deepEqual(snapshot(), before)
  install(output, 'overrides:\n  "@example/services": "file:../services.tgz"\n')
  run(output, pnpm, "run", "build")
  const built = snapshot()
  emit()
  assert.deepEqual(snapshot(), built)
  run(output, pnpm, "--silent", "pack", "--out", join(stage, "checkout.tgz"))
}

// Follow re-exports and shared chunks separately for Node runtime and NodeNext declarations.
function checkClosure(pkg, entry, allowXState) {
  const seen = new Set()
  function visit(path) {
    if (seen.has(path)) return
    seen.add(path)
    const source = read(path)
    assert.doesNotMatch(
      source,
      /effect|@example\/services|PaymentGateway|Standby|Audit|NotUsed/i,
      path,
    )
    if (!allowXState) assert.doesNotMatch(source, /xstate/i, path)
    const refs = ts.preProcessFile(source, true, true)
    assert.deepEqual(refs.typeReferenceDirectives, [], path)
    for (const { fileName } of [...refs.importedFiles, ...refs.referencedFiles]) {
      if (allowXState && fileName === "xstate") continue
      assert.ok(fileName.startsWith("."), fileName)
      const file = resolve(dirname(path), fileName)
      assert.ok(file.startsWith(pkg + sep), file)
      visit(path.endsWith(".d.mts") ? file.replace(/\.mjs$/, ".d.mts") : file)
    }
  }
  visit(join(pkg, entry))
  visit(join(pkg, entry.replace(/\.mjs$/, ".d.mts")))
}

function consume(target) {
  const cwd = join(stage, target)
  mkdirSync(cwd)
  const dependencies = { [name]: "file:../checkout.tgz", xstate }
  if (target === "effect")
    Object.assign(dependencies, {
      [host]: "file:../services.tgz",
      effect,
      "@xstate/effect": adapter,
    })
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({
      type: "module",
      dependencies,
      devDependencies: { "@types/node": devDependencies["@types/node"] },
    }),
  )
  install(cwd)
  const pkg = realpathSync(join(cwd, "node_modules", name))
  assert.ok(pkg.startsWith(realpathSync(cwd) + sep))
  const manifest = JSON.parse(read(join(pkg, "package.json")))
  assert.deepEqual(Object.keys(manifest.exports).sort(), [
    ".",
    "./effect",
    "./package.json",
    "./rules",
  ])
  for (const peer of [host, "effect", "@xstate/effect"])
    assert.equal(manifest.peerDependenciesMeta[peer].optional, true)
  checkClosure(pkg, manifest.exports["."], true)
  checkClosure(pkg, manifest.exports["./rules"], false)
  const script = target + ".mts"
  copyFileSync(join(fixtures, script + ".txt"), join(cwd, script))
  compile(cwd, "--noEmit", "--types", "node", script)
  run(cwd, process.execPath, script)
}

try {
  buildHost()
  buildCheckout()
  consume("pure")
  consume("effect")
  console.log("Installed pure, rules and Effect consumers passed")
} finally {
  rmSync(stage, { recursive: true, force: true })
}
