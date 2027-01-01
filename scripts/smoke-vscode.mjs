// Run against a real desktop installation. No editor or extensions from the user's profile.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  appendFileSync,
  cpSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { packVsix } from "./pack-vsix.mjs"

const packDev = process.argv[2] === "--pack-dev"
const [binary, ...flags] = process.argv.slice(packDev ? 3 : 2)
assert.ok(binary, "Pass the absolute path to the VS Code desktop executable")
const extension = resolve("apps/vscode")
const stage = mkdtempSync(join(tmpdir(), "stateclause editor-"))
const probe = join(stage, "probe")
const runner = join(probe, "run.cjs")

async function launch(mode, vsix) {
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
    execFileSync(binary, [cli, ...profile, "--install-extension", vsix], {
      cwd: root,
      stdio: "inherit",
      timeout: 60000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    })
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
    ...(dev ? ["--extensionTestsPath=" + runner] : []),
    ...flags,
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
  if (!dev) assert.ok(result.beforeReload, "Installed window must reload")
  for (const pid of [result.beforeReload?.server, result.server].filter(Boolean)) {
    // A container init may not reap a terminated child immediately.
    for (let n = 0; n <= 50; n++) {
      try {
        if (/^State:\s+Z/m.test(readFileSync("/proc/" + pid + "/status", "utf8"))) break
      } catch (error) {
        if (error.code === "ENOENT") break
        throw error
      }
      assert.ok(n < 50, "Language server still running: " + pid)
      await delay(100)
    }
  }
}

try {
  mkdirSync(probe)
  writeFileSync(
    join(probe, "package.json"),
    JSON.stringify({
      name: "probe",
      main: "./run.cjs",
      activationEvents: ["onStartupFinished"],
      publisher: "local",
      version: "0.0.1",
      engines: { vscode: "^1.150.0" },
    }),
  )
  cpSync("scripts/vscode-host.cjs", runner)
  cpSync("scripts/vscode-host-contracts.cjs", join(probe, "host-contracts.cjs"))
  // Keep directory modules intact and never open the repository's originals for editing.
  const samples = globSync([
    "examples/models/**/*.sc",
    "scripts/effect-pkg/**/*.sc",
    "skills/stateclause/examples/**/*.sc",
  ])
  for (const sample of samples) cpSync(sample, join(stage, "format", sample))
  cpSync("examples/models/checkout", join(stage, "checkout"), { recursive: true })
  mkdirSync(join(stage, "独立 目录"))
  writeFileSync(
    join(stage, "sample.code-workspace"),
    JSON.stringify({ folders: [{ path: "checkout" }, { path: "独立 目录" }] }),
  )
  await launch("development")
  const artifact = packDev ? packVsix(true) : undefined
  await launch("installed", artifact?.file ?? join(extension, "stateclause.vsix"))
  if (artifact && process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `name=${artifact.id}\npath=${artifact.file}\n`)
  }
} finally {
  rmSync(stage, { recursive: true, force: true })
}
