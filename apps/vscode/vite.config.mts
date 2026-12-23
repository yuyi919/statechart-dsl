import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { isBuiltin } from "node:module"
import { type Rolldown, defineConfig } from "vite-plus"

// vsce packages only the listed files. An external dependency or shared chunk
// would work inside the workspace but fail after offline installation.
function standalone(entry: string, allowed: string[] = []): Rolldown.Plugin {
  return {
    name: "standalone",
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue
        if (chunk.fileName !== entry) this.error("Unexpected chunk: " + chunk.fileName)
        for (const id of [...chunk.imports, ...chunk.dynamicImports]) {
          if (!isBuiltin(id) && !allowed.includes(id)) this.error("Unexpected import: " + id)
        }
      }
    },
  }
}

const common = {
  platform: "node",
  target: "node24",
  fixedExtension: true,
  dts: false,
  sourcemap: true,
} as const

export default defineConfig({
  run: {
    tasks: {
      "build:unit": {
        command: "vp pack",
        dependsOn: [{ task: "build:unit", from: "dependencies" }],
        cache: false,
      },
    },
  },
  pack: [
    {
      ...common,
      entry: { extension: "./src/extension.ts" },
      format: "cjs",
      deps: {
        alwaysBundle: ["vscode-languageclient/node"],
        neverBundle: ["vscode"],
        onlyBundle: false,
      },
      plugins: [
        standalone("extension.cjs", ["vscode"]),
        {
          name: "statechart-grammar",
          buildStart() {
            const fileName = "statechart.tmLanguage.json"
            const grammar = new URL(
              "syntaxes/" + fileName,
              import.meta.resolve("@stateclause/compiler/package.json"),
            )
            this.emitFile({ type: "asset", fileName, source: readFileSync(grammar) })
          },
        },
      ],
    },
    {
      ...common,
      entry: { server: fileURLToPath(import.meta.resolve("@stateclause/compiler/lsp")) },
      format: "esm",
      plugins: [standalone("server.mjs")],
      deps: { onlyBundle: false },
    },
  ],
})
