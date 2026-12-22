import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { createMachine, machineToJSON } from "xstate"
import pkg from "xstate/package.json" with { type: "json" }

await test("validate and simulate accept only the data-only GO transition", (t) => {
  const cli = fileURLToPath(new URL(pkg.bin.xstate, import.meta.resolve("xstate/package.json")))
  const cwd = mkdtempSync(join(tmpdir(), "xstate-cli-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, "events.json"), JSON.stringify([{ type: "GO" }]))

  for (const functional of [false, true]) {
    const target = { target: "paid" } as const
    const machine = createMachine({
      initial: "idle",
      states: { idle: { on: { GO: functional ? () => target : target } }, paid: {} },
    })
    const json = JSON.stringify(machineToJSON(machine))
    assert.equal(json.includes('"@code"'), functional)
    writeFileSync(join(cwd, "machine.json"), json)
    for (const command of ["validate", "simulate"]) {
      const args = [cli, command, "machine.json"]
      if (command === "simulate") args.push("events.json")
      const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 2000 })
      assert.ifError(result.error)
      assert.equal(result.status, functional ? 1 : 0, result.stderr || result.stdout)
      const report: unknown = JSON.parse(result.stdout)
      assert.partialDeepStrictEqual(report, {
        command,
        ok: !functional,
        xstateVersion: pkg.version,
      })
      if (functional) {
        assert.partialDeepStrictEqual(report, {
          error: { code: "EVALUATOR_REQUIRED", details: { paths: ["/states/idle/on/GO"] } },
        })
      } else if (command === "validate") {
        assert.partialDeepStrictEqual(report, {
          result: { valid: true, scope: "definition", runtimePayloadValidation: false },
        })
      } else {
        assert.partialDeepStrictEqual(report, {
          result: {
            effectsExecuted: false,
            trace: [
              { snapshot: { value: "idle" } },
              { event: { type: "GO" }, snapshot: { value: "paid" } },
            ],
          },
        })
      }
    }
  }
})
