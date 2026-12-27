import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { checkBrowser, checkCommands } from "./smoke-compiler.mjs"

const root = resolve(import.meta.dirname, "..")
const pnpm = process.env.npm_execpath ?? "pnpm"
const name = "@stateclause/compiler"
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
  assert.equal(pkg.publishConfig.access, "public")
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
    dependencies: { [name]: "file:" + basename(filename) },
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
    "--input-type=module",
    "-e",
    `
    import assert from "node:assert/strict"
    for (const entry of ["@stateclause/compiler", "@stateclause/compiler/browser"]) {
      const api = await import(entry)
      const report = await api.validateStatechartSource(${JSON.stringify(model)})
      assert.ok(report.ok && report.machineName === "Light")
    }
  `,
  ])
  await checkBrowser(stage)
  await checkCommands(stage, dest)
  assert.match(run(pnpm, ["exec", "stateclause", "install-skill"]), /already installed/i)
  console.log(`Installed ${name}@${pkg.version}: CLI, alias, Node, browser, LSP and MCP passed`)
}

try {
  const packed = JSON.parse(
    run(pnpm, ["--filter", name, "pack", "--pack-destination", stage, "--json"], root),
  )
  const pkg = audit(packed)
  await install(packed.filename, pkg)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
