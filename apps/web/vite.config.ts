import { defineConfig } from "vite-plus"

const paymentExample = "examples/models/features/payment-check.sc"
const demoInputs = ["examples/models/basics", "examples/models/fog-harbor", paymentExample]

// Explicit inputs keep Web tasks cacheable when Linux blocks automatic file tracking.
const workspaceInputs = [
  ...demoInputs.map((file) => (file.endsWith(".sc") ? file : file + "/*.sc")),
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
      "emit:checkout": {
        command:
          "statechart-cli emit-pkg ../../examples/models/checkout -d ../../examples/packages/npm-example --name @stateclause/npm-example",
        dependsOn: ["@stateclause/compiler#build:unit"],
        cache: false,
      },
      "build:checkout": {
        command: "pnpm --dir ../../examples/packages/npm-example run build",
        dependsOn: ["emit:checkout"],
        cache: false,
      },
      "compile:statecharts": {
        command: [
          ...demoInputs.map(
            (file) => `statechart-cli generate ../../${file} -d src/generated --mermaid`,
          ),
          "vp fmt src/generated",
        ].join(" && "),
        dependsOn: [{ task: "build:unit", from: ["dependencies", "devDependencies"] }],
        cache: {
          input: ["vite.config.ts", ...workspaceInputs],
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
            "public/**",
            "index.html",
            "package.json",
            "tsconfig.json",
            "vite.config.ts",
            ".env*",
            { base: "workspace", pattern: "examples/models/checkout/*.sc" },
            { base: "workspace", pattern: "examples/models/effect-checkout/*.sc" },
            { base: "workspace", pattern: "examples/packages/effect-*/dist/**" },
            { base: "workspace", pattern: "examples/packages/effect-*/package.json" },
            { base: "workspace", pattern: "examples/packages/npm-example/dist/**" },
            { base: "workspace", pattern: "examples/packages/npm-example/package.json" },
            { base: "workspace", pattern: "examples/packages/npm-example/.stateclause.json" },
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
