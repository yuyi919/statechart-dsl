import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { writePackage } from "../src/cli/write-package.js"
import {
  compileModuleIR,
  createStatechartServices,
  generateFromModel,
  type Model,
} from "../src/index.js"

async function checkedModel(text: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(text, { documentUri: "file:///a/main.sc", validation: true })
  expect(doc.diagnostics).toEqual([])
  return doc.parseResult.value
}

function stage(cleanup: (fn: () => void) => void) {
  const dir = mkdtempSync(join(import.meta.dirname, ".names-"))
  cleanup(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test("generate diagnoses a constructor conflicting with the public factory before writing --impl", async ({
  onTestFinished,
}) => {
  const destination = stage(onTestFinished)
  const model = await checkedModel(`machine Foo {
    newtype implementFoo = string
    actions { record(x: implementFoo) }
  }`)
  expect(() => generateFromModel(model, { destination, emitImplStub: true })).toThrow(
    /main\.sc:2: .*implementFoo/,
  )
  expect(existsSync(join(destination, "foo.machine.ts"))).toBe(false)
  expect(existsSync(join(destination, "foo.impl.ts"))).toBe(false)
  // Package-local types use private names, so this model can still be packaged.
  writePackage(compileModuleIR(model), destination, "example")
})

test("emit-pkg diagnoses a constructor conflicting with generated rules", async ({
  onTestFinished,
}) => {
  const destination = stage(onTestFinished)
  const model = await checkedModel(`data rulesFoo { Ready }
    machine Foo { ruleset pick -> rulesFoo { _ => rulesFoo.Ready } }`)
  expect(() => writePackage(compileModuleIR(model), destination, "example")).toThrow(
    /main\.sc:1: .*rulesFoo/,
  )
})

test("private helpers avoid constructor names and factory names can coexist with type aliases", async ({
  onTestFinished,
}) => {
  const destination = stage(onTestFinished)
  const model = await checkedModel(`type implementFoo = string
    newtype configFoo = implementFoo
    data rulesFoo { Ready }
    machine Foo { actions { record(x: configFoo) } }`)
  generateFromModel(model, { destination, emitImplStub: true })
  const consumer = join(destination, "consumer.ts")
  writeFileSync(
    consumer,
    `import { implementFoo, configFoo } from "./foo.machine.js"
import { fooImplementations } from "./foo.impl.js"
const x: implementFoo = "test"
implementFoo(fooImplementations)
fooImplementations.actions.record(configFoo(x))
`,
  )
  execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "ES2024",
      "--noEmit",
      consumer,
    ],
    { stdio: "inherit" },
  )
}, 15000)
