import { defineConfig } from "vite-plus"

export default defineConfig({
  run: {
    tasks: {
      "build:unit": {
        command:
          "statechart-cli emit-pkg ../../models/werewolf-configurable --effect --name @example/werewolf-configurable -d dist/model && tsc --noEmit && vp pack",
        dependsOn: ["@stateclause/compiler#build:unit"],
        cache: false,
      },
      demo: {
        command: "node --disallow-code-generation-from-strings demo.mjs",
        dependsOn: ["build:unit"],
        cache: false,
      },
    },
  },
  pack: {
    entry: ["src/index.ts"],
    outDir: "dist/run",
    platform: "node",
    target: "es2024",
    format: "esm",
    fixedExtension: true,
    dts: false,
  },
})
