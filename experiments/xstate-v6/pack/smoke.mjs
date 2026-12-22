import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const pack = import.meta.dirname
const experiment = resolve(pack, "..")
const root = resolve(experiment, "../..")
const read = (file) => readFileSync(file, "utf8")
const manifest = JSON.parse(read(join(pack, "package.json")))
// pnpm 12 sets npm_execpath to its native executable, bypassing shell shims.
const pnpm = process.env.npm_execpath ?? "pnpm"
const store = execFileSync(pnpm, ["store", "path"], { cwd: experiment, encoding: "utf8" }).trim()

function run(cwd, command, ...args) {
  execFileSync(command, args, { cwd, stdio: "inherit", timeout: 90000 })
}

function install(dir, target) {
  const cwd = join(dir, target)
  mkdirSync(cwd)
  const {
    xstate,
    effect,
    "@xstate/effect": adapter,
  } = JSON.parse(read(join(experiment, "package.json"))).dependencies
  const dependencies = { "@spike/checkout": "file:../checkout.tgz", xstate }
  if (target === "effect") {
    Object.assign(dependencies, {
      "@spike/services": "file:../services.tgz",
      effect,
      "@xstate/effect": adapter,
    })
  }
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ type: "module", dependencies }))
  cpSync(join(experiment, "pnpm-workspace.yaml"), join(cwd, "pnpm-workspace.yaml"))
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
  const actual = realpathSync(join(cwd, "node_modules", manifest.name))
  assert.ok(actual.startsWith(realpathSync(cwd)))
  assert.deepEqual(
    readdirSync(actual)
      .filter((name) => name !== "node_modules")
      .sort(),
    ["dist", "package.json"],
  )
  cpSync(join(pack, "consumer.mjs"), join(cwd, "consumer.mjs"))
  run(cwd, process.execPath, "consumer.mjs", target)
  // Same fixture as the source check, without paths or skipLibCheck.
  cpSync(join(experiment, "tests", target + ".ts"), join(cwd, "consumer.ts"))
  run(
    cwd,
    process.execPath,
    join(experiment, "node_modules/typescript/bin/tsc"),
    "--noEmit",
    "--module",
    "NodeNext",
    "--target",
    "ES2024",
    "--strict",
    "consumer.ts",
  )
  return join(actual, "dist")
}

function measure(strategy, dist, tarball) {
  let js = 0
  let dts = 0
  for (const name of readdirSync(dist)) {
    const file = join(dist, name)
    if (name !== "effect.mjs" && name !== "effect.d.mts") {
      assert.doesNotMatch(read(file), /effect|PaymentGateway|@spike\/services/i, name)
    }
    if (name.endsWith(".mjs")) js += statSync(file).size
    else if (name.endsWith(".d.mts")) dts += statSync(file).size
    else assert.fail(name)
  }
  console.log(strategy, { js, dts, tgz: statSync(tarball).size })
}

for (const strategy of ["shared", "dual"]) {
  const dir = mkdtempSync(join(tmpdir(), "checkout-"))
  const build = mkdtempSync(join(experiment, "generated", "build-"))
  try {
    // Generate the exports map from scratch so a disabled generator cannot pass on a stale map.
    writeFileSync(
      join(build, "package.json"),
      JSON.stringify({ ...manifest, exports: undefined }, null, 2),
    )
    for (const file of ["tsconfig.json", "vite.config.ts"])
      cpSync(join(pack, file), join(build, file))
    cpSync(join(experiment, "generated", strategy), join(build, "src"), { recursive: true })
    run(root, pnpm, "exec", "vp", "-C", build, "pack")
    assert.deepEqual(JSON.parse(read(join(build, "package.json"))), manifest)
    const tarball = join(dir, "checkout.tgz")
    run(build, pnpm, "--silent", "pack", "--out", tarball)
    run(join(experiment, "host"), pnpm, "--silent", "pack", "--out", join(dir, "services.tgz"))
    measure(strategy, install(dir, "pure"), tarball)
    install(dir, "effect")
  } finally {
    rmSync(build, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
}
