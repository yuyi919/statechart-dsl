import { defineConfig } from "vite-plus"

export default defineConfig({
  defaultPackage: {
    dev: "./apps/web",
    build: "./apps/web",
    preview: "./apps/web",
    pack: "./apps/server",
  },
  run: {
    cache: { scripts: false, tasks: true },

    tasks: {
      "compile:statecharts": {
        command: 'vp run --filter "./apps/web" compile:statecharts',
        cache: true,
      },
      "build:workspace": {
        command: "vp run -r build:unit",
        cache: true,
      },
      "check:workspace": {
        command: "vp check",
        cache: false,
        dependsOn: ["build:workspace"],
      },
      "audit:boundaries": {
        command:
          "node .agents/skills/module-boundaries/scripts/audit-boundaries.mjs --config .agents/module-boundaries/boundaries.config.json --check",
        cache: false,
      },
      "test:workspace": {
        command: "vp test run",
        cache: false,
        dependsOn: ["build:workspace", "audit:boundaries"],
      },
      "smoke:packages": {
        command: "node scripts/smoke-packages.mjs",
        cache: false,
        dependsOn: ["build:workspace"],
      },
      "verify:workspace": {
        command: "node scripts/smoke-production.mjs",
        cache: false,
        dependsOn: ["check:workspace", "test:workspace", "smoke:packages"],
      },

      "fuzz:openai": {
        command:
          "node packages/statechart-compiler/fuzz/runner.mjs --provider openai --env packages/statechart-compiler/lanzer/.env.openai",
        cache: false,
        dependsOn: ["build:workspace"],
      },
      "fuzz:minimax": {
        command:
          "node packages/statechart-compiler/fuzz/runner.mjs --provider minimax --env packages/statechart-compiler/lanzer/.env.minimax",
        cache: false,
        dependsOn: ["build:workspace"],
      },

      "build:full": {
        command: "vp run --no-cache -r build:unit",
        cache: false,
      },
      "dev:stack": {
        command: "vp run -r --parallel --concurrency-limit 8 watch:workspace",
        dependsOn: [
          "@stateclause/web#compile:statecharts",
          "@stateclause/web#build:checkout",
          "@stateclause/effect-consumer#build:unit",
          "@stateclause/reasoner#build:unit",
        ],
        cache: false,
      },
    },
  },
  lint: {
    options: { typeAware: true, typeCheck: true },
    // The v6 experiment has its own dependency graph and runs tsc via pnpm run check.
    ignorePatterns: ["experiments/xstate-v6/**"],
    // Generated callbacks have fixed signatures and exhaustive rules keep a fallback.
    overrides: [
      {
        files: [
          "examples/packages/npm-example/src/index.ts",
          "examples/packages/effect-example/src/*.ts",
        ],
        rules: { "no-unused-vars": "off", "no-unreachable": "off" },
      },
    ],
  },
  fmt: {
    semi: false,
    // LAI 0.5.2 reads this JSONC file with JSON.parse after removing comments.
    overrides: [{ files: ["**/lai.config.jsonc"], options: { trailingComma: "none" } }],
    singleQuote: false,
    ignorePatterns: [
      ".agents/skills/**",
      "AGENTS.md",
      "backlog/**",
      "examples/packages/npm-example/**",
      "examples/packages/effect-example/**",
    ],
  },
  test: { include: ["{apps,packages}/*/tests/**/*.test.ts", "tests/**/*.test.ts"] },
})
