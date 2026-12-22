import { defineConfig } from "vite-plus"

// Explicit inputs keep Web tasks cacheable when Linux blocks automatic file tracking.
const workspaceInputs = [
  "pnpm-lock.yaml",
  ".node-version",
  "tsconfig.base.json",
  "vite.config.ts",
  "packages/statechart-compiler/dist/**",
  "packages/statechart-compiler/package.json",
].map((pattern) => ({ base: "workspace" as const, pattern }))

export default defineConfig({
  run: {
    tasks: {
      "compile:statecharts": {
        command:
          "statechart-cli generate statecharts -d src/generated --mermaid && vp fmt src/generated",
        dependsOn: [{ task: "build:unit", from: ["dependencies", "devDependencies"] }],
        cache: {
          input: ["statecharts/**/*.sc", "vite.config.ts", ...workspaceInputs],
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
            ...workspaceInputs,
            "src/**",
            "statecharts/**/*.sc",
            "public/**",
            "index.html",
            "package.json",
            "tsconfig.json",
            "vite.config.ts",
            ".env*",
            { base: "workspace", pattern: "packages/{contract,shared}/dist/**" },
            { base: "workspace", pattern: "packages/{contract,shared}/package.json" },
          ],
          remote: false,
          output: ["dist/**"],
        },
      },
      "watch:workspace": {
        command: "vp dev",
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
