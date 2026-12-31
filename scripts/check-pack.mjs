import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { checkBrowser, checkCommands } from "./smoke-compiler.mjs"
import { compiler as name, planBeta, registry } from "./beta-version.ts"

const root = resolve(import.meta.dirname, "..")
const pnpm = process.env.npm_execpath ?? "pnpm"
const stage = mkdtempSync(join(tmpdir(), "stateclause pack-"))
const read = (path) => readFileSync(path, "utf8")
const run = (cmd, args, cwd = stage) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })

// Inspect the archive itself before installing it. Only public resources travel with the JS.
function audit({ filename, size }) {
  const unpack = (file) => run("tar", ["-xOf", filename, "package/" + file])
  const files = run("tar", ["-tzf", filename])
    .trim()
    .split(/\r?\n/)
    .map((file) => {
      assert.match(file, /^package\//)
      return file.slice("package/".length)
    })
  const resources = [
    "package.json",
    "README.md",
    "LICENSE",
    "prompts/statechart-system-prompt.md",
    "syntaxes/statechart.tmLanguage.json",
    "dist/README.md",
    "dist/DSL-SYNTAX.md",
    "dist/langium-config.json",
    "dist/language/statechart.langium",
    "dist/statechart.descriptor.yml",
    "dist/skills/stateclause/SKILL.md",
  ]
  for (const file of resources) assert.ok(files.includes(file), file)
  for (const file of files) {
    assert.doesNotMatch(file, /(^|[./])(__tests__|tests?|spec|src|node_modules|\.\.)([./]|$)/)
    assert.ok(
      resources.includes(file) ||
        file === "CHANGELOG.md" ||
        /^dist\/[\w/-]+(?:\.mjs|\.d\.mts)$/.test(file) ||
        /^dist\/examples\/models\/[\w/-]+\.sc$/.test(file) ||
        /^dist\/skills\/stateclause\/(references\/[\w-]+\.md|examples\/[\w/-]+(\.sc|\/stateclause\.module\.json))$/.test(
          file,
        ),
      `Unexpected tarball entry: ${file}`,
    )
  }
  assert.equal(unpack("LICENSE"), read(join(root, "LICENSE")))
  const log = join(root, "packages/statechart-compiler/CHANGELOG.md")
  if (existsSync(log)) assert.equal(unpack("CHANGELOG.md"), read(log))
  const raw = unpack("package.json")
  assert.doesNotMatch(raw, /catalog:|workspace:/)
  const pkg = JSON.parse(raw)
  assert.equal(pkg.name, name)
  assert.equal(pkg.private, undefined)
  assert.deepEqual(pkg.publishConfig, { access: "public" })
  assert.equal(pkg.repository.url, "git+https://github.com/yuyi919/stateclause.git")
  assert.equal(pkg.repository.directory, "packages/statechart-compiler")
  assert.equal(pkg.license, "MIT")
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    for (const dep of Object.keys(pkg[field] ?? {}))
      assert.ok(!dep.startsWith("@stateclause/"), dep)
  }
  for (const target of [...Object.values(pkg.exports), ...Object.values(pkg.bin)]) {
    assert.ok(files.includes(target.replace(/^\.\//, "")), target)
  }
  for (const entry of [".", "./browser"]) {
    assert.ok(files.includes(pkg.exports[entry].slice(2).replace(/\.mjs$/, ".d.mts")), entry)
  }
  assert.equal(pkg.bin.stateclause, pkg.bin["statechart-cli"])
  console.log(
    `${basename(filename)}: ${size} bytes, ${files.length} files, no workspace or catalog protocols`,
  )
  return pkg
}

async function install(filename, pkg) {
  const manifest = {
    private: true,
    type: "module",
    dependencies: { [name]: "file:" + basename(filename), xstate: pkg.dependencies.xstate },
  }
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest))
  writeFileSync(join(stage, "pnpm-workspace.yaml"), "packages: []\n")
  run(pnpm, [
    "install",
    "--ignore-scripts",
    "--no-frozen-lockfile",
    "--prefer-offline",
    "--package-import-method=copy",
  ])
  const dest = join(stage, "node_modules", name)
  for (const bin of Object.keys(pkg.bin)) {
    const shim = bin + (process.platform === "win32" ? ".cmd" : "")
    assert.ok(existsSync(join(stage, "node_modules/.bin", shim)), shim)
  }
  for (const bin of ["stateclause", "statechart-cli"]) {
    assert.match(run(pnpm, ["exec", bin, "--help"]), /generate/)
    assert.equal(run(pnpm, ["exec", bin, "--version"]).trim(), pkg.version)
  }
  const model = read(join(dest, "README.md")).match(/```sc\r?\n([\s\S]+?)```/)[1]
  writeFileSync(join(stage, "light.sc"), model)
  run(pnpm, ["exec", "stateclause", "check", "light.sc"])
  run(pnpm, ["exec", "statechart-cli", "generate", "light.sc"])
  assert.match(read(join(stage, "generated/light.machine.ts")), /implementLight/)
  run(process.execPath, [
    "--disallow-code-generation-from-strings",
    "--input-type=module",
    "-e",
    `
    import assert from "node:assert/strict"
    import { createActor } from "xstate"
    const source = ${JSON.stringify(model)}
    for (const entry of ["@stateclause/compiler", "@stateclause/compiler/browser"]) {
      const api = await import(entry)
      const report = await api.validateStatechartSource(source)
      assert.ok(report.ok && report.machineName === "Light")
      const live = await api.loadLiveMachine(source)
      assert.ok(live.ok)
      const actor = createActor(live.machine).start()
      const event = { type: "Toggle" }
      actor.send(event)
      assert.equal(actor.getSnapshot().value, "On")
      actor.stop()
      const store = api.createLiveMachineStore()
      assert.ok((await store.apply(source)).ok)
      assert.ok((await store.apply(source + " ")).ok)
      assert.equal(store.rollback().version, 1)
      const { trace } = await api.simulateStatechartSource(source, { steps: [{ event }] })
      assert.deepEqual(trace.map(s => s.state), ["Off", "On"])
      assert.ok((await api.testStatechartSource(source, {
        initial: trace[0], steps: [{ event, expected: trace[1] }],
      })).ok)
    }
  `,
  ])
  await checkBrowser(stage)
  await checkCommands(stage, dest)
  assert.match(run(pnpm, ["exec", "stateclause", "install-skill"]), /already installed/i)
  console.log(`Installed ${name}@${pkg.version}: CLI, alias, Node, browser, LSP and MCP passed`)
}

function pack(cwd, ...options) {
  return JSON.parse(run(pnpm, [...options, "pack", "--pack-destination", stage, "--json"], cwd))
}

// Start with the workspace pack so pnpm has already expanded catalog: and workspace:.
// Only edit its temporary copy. Audit and install the final archive before exporting it.
async function betaPack(original) {
  const plan = join(stage, "plan.json")
  run(pnpm, ["exec", "changeset", "status", "--output", plan], root)
  const version = await planBeta(JSON.parse(read(plan)).releases)
  run("tar", ["-xzf", original.filename])
  const dir = join(stage, "package")
  const manifest = join(dir, "package.json")
  const pkg = JSON.parse(read(manifest))
  pkg.version = version
  pkg.gitHead = run("git", ["rev-parse", "HEAD"], root).trim()
  writeFileSync(manifest, JSON.stringify(pkg, null, 2) + "\n")
  const guide = join(dir, "README.md")
  const command = `pnpm add -D ${name}`
  writeFileSync(guide, read(guide).replace(command + "\n", command + "@beta\n"))
  const candidate = pack(dir, "--ignore-workspace")
  assert.equal(candidate.version, version)
  assert.deepEqual(
    candidate.files.map((f) => f.path).sort(),
    original.files.map((f) => f.path).sort(),
  )
  return candidate
}

function exportBeta(packed, pkg, dryRun) {
  const file = basename(packed.filename)
  assert.equal(file, `stateclause-compiler-${pkg.version}.tgz`)
  assert.equal(pkg.version, packed.version)
  assert.equal(pkg.gitHead, run("git", ["rev-parse", "HEAD"], root).trim())
  assert.match(
    run("tar", ["-xOf", packed.filename, "package/README.md"]),
    /pnpm add -D @stateclause\/compiler@beta\b/,
  )
  if (dryRun) {
    run(pnpm, [
      "exec",
      "npm",
      "publish",
      "./" + file,
      "--dry-run",
      "--ignore-scripts",
      "--access",
      "public",
      "--tag",
      "beta",
      "--registry",
      registry,
    ])
  }
  const integrity =
    "sha512-" + createHash("sha512").update(readFileSync(packed.filename)).digest("base64")
  assert.equal(integrity, packed.integrity)
  const output = join(root, "dist/beta")
  mkdirSync(output, { recursive: true })
  copyFileSync(packed.filename, join(output, file))
  console.log(`dist/beta/${file} @ ${pkg.gitHead}\n${integrity}`)
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${pkg.version}\nintegrity=${integrity}\nnode=${process.versions.node}\n`,
    )
  }
}

try {
  const mode = process.argv.slice(2).join(" ")
  assert(["", "--beta", "--beta --dry-run"].includes(mode), `Unknown pack mode: ${mode}`)
  const original = pack(root, "--filter", name)
  const packed = mode ? await betaPack(original) : original
  const pkg = audit(packed)
  await install(packed.filename, pkg)
  if (mode) exportBeta(packed, pkg, mode === "--beta --dry-run")
} finally {
  rmSync(stage, { recursive: true, force: true })
}
