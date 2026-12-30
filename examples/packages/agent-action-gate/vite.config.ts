import { defineConfig } from "vite-plus"

export default defineConfig({
  run: {
    tasks: {
      "build:unit": {
        command:
          "statechart-cli generate ../../models/agent-action-gate/agent-action-gate.sc -d dist/model && tsc --noEmit && vp pack",
        dependsOn: ["@stateclause/compiler#build:unit"],
        cache: false,
      },
      demo: {
        command: "node --disallow-code-generation-from-strings run.mjs",
        dependsOn: ["build:unit"],
        cache: false,
      },
    },
  },
  pack: {
    entry: ["src/replay.ts"],
    outDir: "dist/run",
    platform: "neutral",
    target: "es2024",
    format: "esm",
    fixedExtension: true,
    dts: false,
  },
})
