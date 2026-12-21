# Vite+ integration checks

## Dependencies and versions

- Compare `vp toolchain vite-plus-core` and `vp toolchain vitest` against the lockfile, package overrides/resolutions, catalogs, and installed dependency paths. Use the actual package manager's graph (e.g. `pnpm why -r vite` and `pnpm why -r vitest`), not just direct manifest entries. The core alias is a different package; do not copy the displayed upstream Vite version into its slot. Preserve public peer ranges unless you have evidence to change what you support.
- Common node tests can import from `vite-plus/test` and do not need a second direct Vitest. Check version-matched guidance on override syntax and when a provider truly needs package-local `vitest`; inspect its upstream peer range even if overrides make the install quiet. Verify a representative test with mocks or a real provider run when integration is involved. Avoid treating every `@vitest/*` name as a lockstep package without checking its release line.
- A mixed plugin graph can compile yet load a different Vite or Vitest. For an audit, check resolved copies first. If recommending a constraint absent from the project-local install guide, distinguish whether it affects the current graph or only prevents future divergence.

Sources: [Project-local CLI](https://viteplus.dev/guide/local-cli), [Migration rules](https://viteplus.dev/guide/migrate-rules), [Test](https://viteplus.dev/guide/test), [Vitest 5 upgrade](https://viteplus.dev/guide/vitest-v5).

## Git hooks and CI

For task graph semantics and an experiment checklist, see [task orchestration](task-orchestration.md).

- Separate the tracked hook script, the generated dispatcher, the local Git hooks path, and the staged rules. `vp hooks status` can distinguish them. Preserve existing hooks and opt-outs; do not silently replace a different hook path, particularly with linked worktrees. If testing staged auto-fixes, use an isolated Git repo with both staged and unstaged edits, then inspect index and worktree. Keep non-mutating CI gates even when local hooks are enabled.
- Either the pinned Node + package-manager bootstrap with local `vp` or the official setup action can work. Verify runtime selection, exact dependency installation, and the CLI actually invoked after setup. Make sure the repo's frozen install stays authoritative if replacing the bootstrap. Hooks need not run on CI when explicit gates do; check the release docs for a supported opt-out.
- Dependency-store caching is separate from Vite Task output caching. In the 1.10 documentation, package.json scripts are uncached by default and config-defined tasks are cached by default; verify the active release and settings. Measure before adding caching. For a proposed task cache, run cold/warm, change an input and a relevant env key, delete outputs and check restoration. Include shared source, config, lockfile and relevant public files in the validation workload. Keep tasks that mutate external state uncached; don't add remote caching without deciding data scope and credentials.

Sources: [Commit hooks](https://viteplus.dev/guide/commit-hooks), [CI](https://viteplus.dev/guide/ci), [Run](https://viteplus.dev/guide/run), [Task caching](https://viteplus.dev/guide/cache).

## Browser behavior and artifacts

- Static bundling does not prove framework-specific dev behavior. If Fast Refresh or other plugin behavior matters, change a component in a test app and observe whether expected state survives. Add a compatible plugin only if there is a concrete requirement or gap. A pure unit suite and browser/component/E2E tests answer different questions; provision optional providers and browsers only for a real browser contract.
- `vp build` bundles apps; `vp pack` builds library outputs. Package-manager packing produces a tarball and tests a different boundary. Do not add library builds for source-only private packages by default. For publishable packages, inspect actual tarball files and exports and test imports from an isolated consumer. Treat custom license outputs, offline artifacts and production smoke tests as separate gates when the repo ships them.

Sources: [Monorepo](https://viteplus.dev/guide/monorepo), [Build](https://viteplus.dev/guide/build), [Pack](https://viteplus.dev/guide/pack).
