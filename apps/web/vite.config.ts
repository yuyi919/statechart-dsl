import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite-plus"

const compilerExamples = "packages/statechart-compiler/examples"
const paymentExample = `${compilerExamples}/payment-check.sc`

// Explicit inputs keep Web tasks cacheable when Linux blocks automatic file tracking.
const workspaceInputs = [
  paymentExample,
  "pnpm-lock.yaml",
  ".node-version",
  "tsconfig.base.json",
  "vite.config.ts",
  "packages/statechart-compiler/dist/**",
  "packages/statechart-compiler/package.json",
].map((pattern) => ({ base: "workspace" as const, pattern }))

export default defineConfig({
  resolve: {
    alias: {
      "@statechart-examples": fileURLToPath(new URL(`../../${compilerExamples}`, import.meta.url)),
    },
  },
  define: {
    __CHECKOUT_SOURCE__: JSON.stringify(
      ["checkout.sc", "payment.sc"]
        .map((file) =>
          readFileSync(new URL(`../../examples/checkout/${file}`, import.meta.url), "utf8"),
        )
        .join("\n"),
    ),
  },
  run: {
    tasks: {
      "emit:checkout": {
        command:
          "statechart-cli emit-pkg ../../examples/checkout -d ../../examples/npm-example --name @stateclause/npm-example",
        dependsOn: ["@stateclause/compiler#build:unit"],
        cache: false,
      },
      "build:checkout": {
        command: "pnpm --dir ../../examples/npm-example run build",
        dependsOn: ["emit:checkout"],
        cache: false,
      },
      "compile:statecharts": {
        command: `statechart-cli generate statecharts -d src/generated --mermaid && statechart-cli generate ../../${paymentExample} -d src/generated --mermaid && vp fmt src/generated`,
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
          "build:checkout",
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
            { base: "workspace", pattern: "examples/checkout/*.sc" },
            { base: "workspace", pattern: "examples/npm-example/dist/**" },
            { base: "workspace", pattern: "examples/npm-example/package.json" },
            { base: "workspace", pattern: "examples/npm-example/.stateclause.json" },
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
