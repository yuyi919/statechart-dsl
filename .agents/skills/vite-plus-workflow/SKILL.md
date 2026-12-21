---
name: vite-plus-workflow
description: Set up, audit, migrate, upgrade, or debug Vite+ (vp) in a project or monorepo. Use for project-local CLI, workspace config, lint/type checks, Vitest, task dispatch and caching, Git hooks, builds, and CI parity. Plain Vite alone does not imply Vite+.
---

# Vite+ workflow

## Establish the actual toolchain

Read repository instructions, manifests, lockfile, runtime pins, workspace config, Vite+ configs, and CI. Identify the working directory, package manager, release, app targets, and whether the task is an audit, a new setup, a migration, or an upgrade. Prefer the already-pinned project binary and the repo's locked install command. In pnpm, `pnpm exec vp toolchain` and `pnpm exec vp <command> --help` identify the toolchain and supported flags. Bare `vp` may be a different global binary; do not require one if the project-local CLI suffices. For APIs and version-specific behavior, read the installed `node_modules/vite-plus/docs` and confirm with the CLI. Use [official Vite+ docs](https://viteplus.dev/guide/) for recommendations, but don't apply newer examples to an older pin.

## Choose the right workflow

- **Audit or repair:** Baseline first. Report an observed failure, a conditional integration risk, an optional improvement, or an intentional omission as different things. Do not run a migrator or update dependencies just to audit.
- **Create:** Use the target release's `vp create` in an empty destination; confirm its template choices with its help. An empty-project scaffold is not a migration plan.
- **Migrate or upgrade:** Use the version-matched [migration](https://viteplus.dev/guide/migrate) or [project upgrade](https://viteplus.dev/guide/upgrade-project) flow on an isolated checkout. Capture the original gates, inspect generated diffs and the resolved graph, preserve custom hooks and publication behavior, and re-run the same gates. Do not replace the package manager or install a global CLI as a side effect.

## Dispatch and configuration

- Distinguish built-ins (`vp check`, `vp test`, `vp build`) from named scripts or tasks (`vp run <task>`). A script named `build` may do more than `vp build`. Verify the actual app cwd: use an explicitly targeted builtin (`vp -C <app> build` if supported) or a filtered script (`vp run --filter <selector> build`). In workspace recursion, inspect the planned packages; a package without a build script can intentionally be skipped.
- Put shared lint/format policy at the workspace root; use root overrides for scope differences. Keep app-specific dev/build plugins in app configs. Run the root gate from the root. Verify which test config governs collection instead of assuming app build plugins or test settings are merged automatically.
- `vp check` is a static gate, not a test run. Verify formatting, lint rules and semantic types independently if needed. Current Vite+ uses both `lint.options.typeAware` and `typeCheck` for this type-check path. Use `--fix` only when changing files is intended. For tests, verify discovery and run a non-watch command in CI; use a browser runner when the contract actually depends on browser behavior.
- Use `vpx ./path/to/script.ts` for local TS entry points if supported. A package-name invocation is not the same as a file invocation; do not rely on implicit downloads. Keep install and lockfile changes explicit.

## Workspace task graphs

For Turbo-style orchestration, direct targets, dependency selectors, long-running tasks, or cache validation, read [task orchestration](references/task-orchestration.md). Confirm the resolved plan and exercise at least one clean targeted run and one affected-dependency change before adding any cache or narrowing CI.

## Prove the result

In a clean checkout, run the frozen/immutable install, intended static gates and tests, and the actual app/package build scripts. For discovery compare the file list against the expected suites (e.g. `vp test list --filesOnly`, where available). For task selection use `vp run --dry-run`, where supported, and check cwd and dependencies. Smoke-test what ships, including custom artifacts or public exports that compilation alone doesn't verify. Label CI observations separately from local reproductions and say what you didn't run.

Read [integration checks](references/integrations.md) when touching dependency aliases, Git hooks, CI caching, browser test providers, or distribution.
