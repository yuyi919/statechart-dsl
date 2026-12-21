import { defineConfig } from "vite-plus"

export default defineConfig({
  run: {
    tasks: {
      "compile:statecharts": {
        command:
          "statechart-cli generate statecharts -d src/generated --mermaid && vp fmt src/generated",
        dependsOn: [{ task: "build:unit", from: ["dependencies", "devDependencies"] }],
        cache: {
          input: ["statecharts/**/*.sc"],
          output: ["src/generated/**"],
          remote: false,
        },
      },
      "build:unit": {
        command: "vp build",
        dependsOn: [
          "compile:statecharts",
          { task: "build:unit", from: ["dependencies", "devDependencies"] },
        ],
        cache: {
          input: [
            { auto: true },
            { base: "workspace", pattern: "pnpm-lock.yaml" },
            { base: "workspace", pattern: ".node-version" },
          ],
          remote: false,
          output: ["dist/**"],
        },
      },
      "watch:workspace": {
        command: "vp dev",
        dependsOn: ["compile:statecharts"],
        cache: false,
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:3001" },
  },
})
