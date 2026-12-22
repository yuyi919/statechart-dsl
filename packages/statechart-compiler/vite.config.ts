import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { defineConfig } from "vite-plus"

export default defineConfig({
  run: {
    tasks: {
      "langium:generate": {
        command: "langium generate && vp fmt src/language/generated syntaxes",
        cache: {
          input: ["src/language/statechart.langium", "langium-config.json"],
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
    entry: [
      "src/index.ts",
      "src/browser.ts",
      "src/cli/main.ts",
      "src/language/main.ts",
      "src/mcp/main.ts",
    ],
    plugins: [
      {
        name: "statechart-syntax-manual",
        buildStart() {
          const file = resolve(import.meta.dirname, "../../docs/dsl-syntax.md")
          this.addWatchFile(file)
          this.emitFile({ type: "asset", fileName: "dsl-syntax.md", source: readFileSync(file) })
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
