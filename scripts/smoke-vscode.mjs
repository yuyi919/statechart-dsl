// Run against a real desktop installation. No editor or extensions from the user's profile.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const binary = process.argv[2]
assert.ok(binary, "Pass the absolute path to the VS Code desktop executable")
const extension = resolve("apps/vscode")
const stage = mkdtempSync(join(tmpdir(), "stateclause editor-"))
const probe = join(stage, "probe")
const runner = join(probe, "run.cjs")

function launch(mode) {
  const root = join(stage, mode)
  const settings = join(root, "profile/User")
  mkdirSync(settings, { recursive: true })
  writeFileSync(
    join(settings, "settings.json"),
    JSON.stringify({
      "files.associations": { "foreign.sc": "plaintext" },
      "security.workspace.trust.startupPrompt": "never",
      "workbench.startupEditor": "none",
      "telemetry.telemetryLevel": "off",
      "extensions.autoUpdate": false,
      "update.mode": "none",
    }),
  )
  const profile = [
    "--user-data-dir",
    join(root, "profile"),
    "--extensions-dir",
    join(root, "extensions"),
  ]
  const dev = mode === "development"
  if (!dev) {
    const cli = join(
      resolve(binary, ".."),
      process.platform === "darwin" ? "../Resources" : "resources",
      "app/out/cli.js",
    )
    execFileSync(
      binary,
      [cli, ...profile, "--install-extension", join(extension, "stateclause.vsix")],
      {
        cwd: root,
        stdio: "inherit",
        timeout: 60000,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      },
    )
  }
  const report = join(root, "result.json")
  const args = [
    ...profile,
    "--disable-gpu",
    "--skip-welcome",
    "--skip-release-notes",
    "--disable-updates",
    "--disable-extension=github.copilot-chat",
    "--extensionDevelopmentPath=" + (dev ? extension : probe),
    "--extensionTestsPath=" + runner,
    ...process.argv.slice(3),
  ]
  if (dev) args.push(join(stage, "sample.code-workspace"))
  execFileSync(binary, args, {
    cwd: root,
    timeout: 90000,
    stdio: "inherit",
    env: { ...process.env, SC_REPORT: report, SC_MODE: mode },
  })
  const result = JSON.parse(readFileSync(report, "utf8"))
  console.log(mode, result)
  assert.equal(result.passed, true)
  if (result.server) assert.throws(() => process.kill(result.server, 0), { code: "ESRCH" })
}

try {
  mkdirSync(probe)
  writeFileSync(
    join(probe, "package.json"),
    JSON.stringify({
      name: "probe",
      publisher: "local",
      version: "0.0.1",
      engines: { vscode: "*" },
    }),
  )
  cpSync("scripts/vscode-host.cjs", runner)
  cpSync("examples/models/checkout", join(stage, "checkout"), { recursive: true })
  mkdirSync(join(stage, "独立 目录"))
  writeFileSync(
    join(stage, "sample.code-workspace"),
    JSON.stringify({ folders: [{ path: "checkout" }, { path: "独立 目录" }] }),
  )
  launch("development")
  launch("installed")
} finally {
  rmSync(stage, { recursive: true, force: true })
}
