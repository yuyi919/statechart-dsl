import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { parse, stringify } from "yaml"
import { defineConfig } from "vite-plus"

const templates = "\0statechart-templates/"

export default defineConfig({
  run: {
    tasks: {
      "langium:generate": {
        command:
          "langium generate && node scripts/extend-textmate.mjs && vp fmt src/language/generated syntaxes",
        cache: {
          input: [
            "src/language/statechart.langium",
            "langium-config.json",
            "scripts/extend-textmate.mjs",
          ],
          output: ["src/language/generated/**", "syntaxes/**"],
          remote: false,
        },
      },
      "build:unit": {
        command: "vp pack",
        dependsOn: ["langium:generate", { task: "build:unit", from: "dependencies" }],
        cache: false,
      },
    },
  },
  pack: {
    // Keep the entry, references and runnable modules together for consumers.
    copy: [{ from: "../../skills/stateclause", to: "dist/skills" }],
    entry: [
      "src/index.ts",
      "src/browser.ts",
      "src/cli/main.ts",
      "src/language/main.ts",
      "src/mcp/main.ts",
    ],
    plugins: [
      {
        name: "statechart-resources",
        // Vitest resolves ?raw natively. Preserve the exact same TypeScript
        // helpers in the installed, dependency-free emitter templates.
        resolveId(source) {
          const template =
            /^\.\.\/runtime\/(rule-(?:dispatch|option|payload|scalar|arguments)\.ts)\?raw$/.exec(
              source,
            )
          if (template) return templates + template[1]
        },
        load(id) {
          if (!id.startsWith(templates)) return
          const path = resolve(import.meta.dirname, "src/runtime", id.slice(templates.length))
          this.addWatchFile(path)
          return "export default " + JSON.stringify(readFileSync(path, "utf8"))
        },
        buildStart() {
          const read = (path: string) => {
            const file = resolve(import.meta.dirname, path)
            this.addWatchFile(file)
            return readFileSync(file, "utf8")
          }
          const asset = (fileName: string, source: string) =>
            this.emitFile({ type: "asset", fileName, source })
          const descriptor = "statechart.descriptor.yml"
          const corpus = parse(read(descriptor))
          // The installed package exposes compiled services and omits the workspace test suite.
          delete corpus.tests
          const service = (file: string) => file.replace("./src/", "./").replace(/\.ts$/, ".mjs")
          corpus.services.module = service(corpus.services.module)
          corpus.services.scope_provider = service(corpus.services.scope_provider)
          for (const validator of corpus.services.validators)
            validator.path = service(validator.path)
          const config = JSON.parse(read(corpus.langiumConfig))
          for (const language of corpus.languages) {
            const grammar = language.grammar.replace("./src/", "")
            asset(grammar, read(language.grammar))
            language.grammar = "./" + grammar
          }
          for (const language of config.languages) {
            language.grammar = language.grammar.replace("src/", "")
            language.textMate.out = "../" + language.textMate.out
          }
          config.out = config.out.replace("src/", "")
          asset("langium-config.json", JSON.stringify(config, null, 2))
          for (const example of corpus.examples) {
            const file = example.file.replace(/^\.\.\/\.\.\//, "")
            asset(file, read(example.file))
            example.file = "./" + file
          }
          for (const doc of corpus.documentation) {
            if (doc.src.startsWith("../../skills/")) {
              doc.src = doc.src.replace("../../", "./")
              continue
            }
            if (doc.src.startsWith("./prompts/")) {
              doc.src = "." + doc.src
              continue
            }
            const file = doc.src.split("/").at(-1)
            asset(file, read(doc.src))
            doc.src = "./" + file
          }
          asset(descriptor, stringify(corpus))
        },
      },
    ],
    platform: "node",
    target: "es2023",
    format: "esm",
    fixedExtension: true,
    unbundle: true,
    dts: true,
    exports: { enabled: false },
  },
})
