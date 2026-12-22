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
    entry: { server: "./src/server.ts" },
    platform: "node",
    target: "node26",
    format: "esm",
    fixedExtension: true,
    outDir: "dist",
    clean: true,
    dts: false,
    sourcemap: true,
    deps: {
      alwaysBundle: [/^@stateclause\//, "sirv"],
      onlyBundle: ["sirv", "@polka/url", "mrmime", "totalist"],
    },
  },
})
