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
      "test:workspace": {
        command: "vp test run",
        cache: false,
        dependsOn: ["build:workspace"],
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
        command: "echo success",
        dependsOn: ["dev:prepare-libraries", "compile:statecharts"],
        cache: false,
      },
      "dev:stack": {
        command: "vp run -r --parallel watch:workspace",
        dependsOn: ["dev:prepare-libraries", "compile:statecharts"],
        cache: false,
      },
      "dev:prepare-libraries": { command: "pnpm run build:packages", cache: false },
    },
  },
  lint: { options: { typeAware: true, typeCheck: true } },
  fmt: {
    semi: false,
    singleQuote: false,
    ignorePatterns: [
      ".agents/skills/**",
      "AGENTS.md",
      "backlog/**",
      "packages/statechart-compiler/src/language/generated/**",
      "packages/statechart-compiler/syntaxes/**",
      "apps/web/src/generated/**",
    ],
  },
  test: { include: ["{apps,packages}/*/tests/**/*.test.ts", "tests/**/*.test.ts"] },
})
