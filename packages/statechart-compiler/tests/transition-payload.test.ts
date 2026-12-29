import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("optional payloads survive match bindings and are absent on timers", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".consumer-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "delay.sc")
  writeFileSync(
    source,
    `type Info = { nested?: { n: number } }
data Decision { Wait(info: Info) }
machine Delay {
 events { GO(q: string, info: Info) }
 actions { show(q: string | undefined) record(n: number | undefined) }
 guards { missing(q: string | undefined) }
 ruleset pick(event: GO) -> Decision { _ => Decision.Wait(event.info) }
 initial idle
 state idle {
   on GO -> match pick(event) {
     Decision.Wait(info) => waiting / show(event.q), record(info.nested.n), record(event.info.nested.n)
   }
 }
 state waiting { after 1s [guard missing(event.q)] -> idle / show(event.q) }
}`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  const code = emitSource(compileModuleIR(doc!.parseResult.value))
  const file = join(stage, "consumer.mts")
  writeFileSync(
    file,
    code +
      `
import assert from "node:assert/strict"
import {createActor,SimulatedClock} from "xstate"
const clock = new SimulatedClock()
const log: unknown[] = []
const actor=createActor(implementDelay({
  actions: {show(q){log.push(q)},record(n){log.push(n)}},
  guards: {missing(q){log.push("guard",q);return q===undefined}}
}),{clock}).start()
for (const info of [{},{nested:{n:0}}]) {
  actor.send({type:"GO",q:"ok",info})
  clock.increment(1000)
  assert.equal(actor.getSnapshot().value,"idle")
}
actor.stop()
assert.deepEqual(log,["ok",undefined,undefined,"guard",undefined,undefined,"ok",0,0,"guard",undefined,undefined])
`,
  )
  execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--strict",
      "--types",
      "node",
      "--module",
      "NodeNext",
      "--target",
      "ES2024",
      "--noEmit",
      file,
    ],
    { cwd: stage, stdio: "inherit" },
  )
  execFileSync(process.execPath, [file], { stdio: "inherit" })
}, 15000)
