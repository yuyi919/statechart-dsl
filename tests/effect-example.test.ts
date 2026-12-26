import { execFileSync } from "node:child_process"
import { readFileSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { test, expect } from "vite-plus/test"
import { checkClosure } from "../scripts/effect-pkg/check-closure.ts"

test("workspace root and rules stay pure through shared JS and declaration chunks", () => {
  const pkg = realpathSync("examples/packages/effect-example")
  const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")) as {
    exports: { ".": string; "./rules": string }
  }
  checkClosure(pkg, manifest.exports["."], true)
  checkClosure(pkg, manifest.exports["./rules"], false)
})

test("Effect roots reject the plain XState host before invocation, including restored actors", () => {
  execFileSync(process.execPath, ["examples/packages/effect-consumer/tests/host-check.ts"], {
    timeout: 15000,
  })
}, 20000)

test("the Node consumer exercises the built Effect package", () => {
  const output = execFileSync(
    process.execPath,
    ["examples/packages/effect-consumer/src/checkout.ts"],
    {
      encoding: "utf8",
      timeout: 15000,
    },
  )
  expect(output).toContain("PaymentDeclined")
  expect(output).toContain("cancelled")
  expect(output).toContain("Result.Err")
}, 20000)
