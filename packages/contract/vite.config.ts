import { defineConfig } from "vite-plus"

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
  pack: {
    entry: ["src/index.ts"],
    platform: "neutral",
    target: "es2023",
    format: "esm",
    fixedExtension: true,
    unbundle: true,
    dts: true,
    exports: { enabled: true },
  },
})
