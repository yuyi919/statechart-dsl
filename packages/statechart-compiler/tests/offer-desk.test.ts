import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"
import { compileDualFixture } from "./dual-fixture.js"

const source = readFileSync(
  join(import.meta.dirname, "../../../skills/stateclause/examples/offer-desk.sc"),
  "utf8",
)

test("Q16 narrows a captured memo for required state input without changing Offer or show", async ({
  onTestFinished,
}) => {
  expect((await validateStatechartSource(source)).diagnostics).toEqual([])
  const consumer = readFileSync(join(import.meta.dirname, "offer-desk-consumer.mts.txt"), "utf8")
  const dest = await compileDualFixture(source, onTestFinished, consumer)
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
