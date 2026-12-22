import { readdirSync, readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"
import { EmptyFileSystem } from "langium"
import { expect, test } from "vite-plus/test"
import { parse } from "yaml"
import { createStatechartServices } from "../src/language/statechart-module.js"

const root = resolve(import.meta.dirname, "..")
const read = (file: string) => readFileSync(resolve(root, file), "utf8")
const config = JSON.parse(read("lai.config.jsonc"))
const descriptor = parse(read(config.descriptor.path)) as {
  version: string
  langiumConfig: string
  languages: { name: string; description: string; grammar: string; caseInsensitive: boolean }[]
  services: {
    module: string
    scope_provider: string
    validators: { language: string; path: string }[]
  }
  serviceDetails: { createServicesFunc: string; createServicesAttributes: string[] }
  examples: { name: string; file: string; tags: string[] }[]
  documentation: { src: string; priority: string }[]
  tests: string[]
}

function validate(d: typeof descriptor) {
  const file = (path: string) => expect(statSync(resolve(root, path)).isFile(), path).toBe(true)
  expect(d.version).toBe(config.version)
  expect(d.langiumConfig).toBe(config.langium.configPath)
  const langium = parse(read(d.langiumConfig))
  expect(d.languages).toHaveLength(1)
  for (const { name, description, grammar, caseInsensitive } of d.languages) {
    expect(description.trim()).toBeTruthy()
    expect(config.langium.languages).toEqual([{ id: name, grammarPath: grammar, caseInsensitive }])
    expect(langium.languages).toMatchObject([{ id: name, grammar: grammar.replace(/^\.\//, "") }])
    file(grammar)
  }
  expect(d.services.module).toBe("./src/language/statechart-module.ts")
  file(d.services.module)
  file(d.services.scope_provider)
  expect(d.serviceDetails.createServicesFunc).toBe(createStatechartServices.name)
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  expect(d.serviceDetails.createServicesAttributes).toEqual(["Statechart"])
  expect(d.services.validators).toHaveLength(1)
  for (const validator of d.services.validators) {
    file(validator.path)
    expect(validator.language).toBe(Statechart.LanguageMetaData.languageId)
  }
  expect(d.examples.length).toBeGreaterThan(0)
  for (const example of d.examples) {
    expect(example.name.trim()).toBeTruthy()
    expect(Array.isArray(example.tags)).toBe(true)
    file(example.file)
  }
  expect(d.documentation.map((doc) => doc.src)).toContain(config.sysprompt.path)
  for (const doc of d.documentation) {
    expect(["high", "medium", "low"]).toContain(doc.priority)
    file(doc.src)
  }
  for (const dir of [...d.tests, config.evaluations.directory])
    expect(statSync(resolve(root, dir)).isDirectory()).toBe(true)
}

test("LAI resolves one descriptor and its actual compiler services and resources", () => {
  expect(readdirSync(root).filter((name) => /\.descriptor\.ya?ml$/.test(name))).toEqual([
    config.descriptor.path,
  ])
  validate(descriptor)
})

test("rejects a missing validator even inside a list", () => {
  const copy = structuredClone(descriptor)
  copy.services.validators[0]!.path = "missing-validator.ts"
  expect(() => validate(copy)).toThrow(/missing-validator/)
})
