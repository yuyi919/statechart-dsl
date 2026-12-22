import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { defineConfig, normalizePath } from "vite-plus"

const paymentExample = "packages/statechart-compiler/examples/payment-check.sc"
const sourcePath = (file: string) =>
  normalizePath(fileURLToPath(new URL(`../../${file}`, import.meta.url)))
const paymentPath = sourcePath(paymentExample)
const checkoutPaths = ["checkout.sc", "payment.sc"].map((file) =>
  sourcePath(`examples/checkout/${file}`),
)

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
  // These sources are build inputs, not runtime package exports. Re-read the
  // defines on edits just as Vite does when an imported config file changes.
  plugins: [
    {
      name: "watch-statechart-examples",
      apply: "serve",
      configResolved(config) {
        config.configFileDependencies.push(paymentPath, ...checkoutPaths)
      },
    },
  ],
  define: {
    __PAYMENT_SOURCE__: JSON.stringify(readFileSync(paymentPath, "utf8")),
    __CHECKOUT_SOURCE__: JSON.stringify(
      checkoutPaths.map((file) => readFileSync(file, "utf8")).join("\n"),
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
