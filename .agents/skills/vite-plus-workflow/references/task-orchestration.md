# Vite Task in a monorepo

Use this when adopting a task graph, reviewing incremental selection, migrating from Turbo, or deciding whether a step is safe to cache. Confirm behavior against the project's resolved `vp toolchain`, local documentation and CLI help before transferring an example between versions. Examples below were checked on Vite+ 1.10.0 unless explicitly described as an experiment.

## Separate package selection, ordering, and replay

| Question | Vite Task mechanism | What not to assume |
| --- | --- | --- |
| Which packages enter the plan? | `vp run -r build:unit` selects the workspace; `vp run -t '@scope/web#build:unit'` selects a target plus its dependency closure; `--filter '{./packages/shared}...'` selects that directory package and its dependencies, `--filter '...{./packages/shared}'` selects it and its dependents. Use `--fail-if-no-match` in required filtered steps. | Don't combine `--filter` with `-r`. A filter is not Git-based change detection. On 1.10.0, Turbo's `--affected` and `[ref]` selection are not supported. |
| What must finish first? | Manifest edges order a recursive/transitive run. Add task-local `dependsOn` when an ordinary targeted task needs prerequisites, or task names differ. Reference `"check"` in the same package, `"@scope/core#build:unit"` across packages, or `{ task: "build:unit", from: "dependencies" }` for matching tasks in direct declared workspace dependencies. | Don't copy Turbo's `^build` syntax or assume selecting one package automatically prepares dist. The object resolves only dependencies that define that task; use the manifest's runtime dependency field for build artifacts. |
| Can output be replayed? | Per-task policy plus Vite Task's automatic data tracking and optional `cache.input`, `cache.output`, `cache.env`. Use `vp run`, not bare `vp build`, for Vite Task caching. | A dependency edge isn't a cache key spec; a valid build graph isn't proof a hit restores all needed output. |

A concrete app task:

```ts
export default defineConfig({
  run: {
    tasks: {
      "build:unit": {
        command: "vp build",
        dependsOn: [{ task: "build:unit", from: "dependencies" }],
        cache: false,
      },
    },
  },
})
```

Keep package tasks beside package dev/build config. Shared library tasks can call `vp pack`; a Web app calls `vp build`; Node packaging follows its artifact contract. A package script and a config task cannot own the same name. Each configured task needs a real command. For an aggregate with unknown future packages, a root task can invoke `vp run -r build:unit`; inspect whether Vite Task expands it into the plan. Use normal dependency selections rather than a hardcoded list if it is valid for all packages. Do not imply plugin hooks can register Vite Tasks.

```text
pnpm exec vp run --json
pnpm exec vp run --no-cache --dry-run --json '@scope/web#build:unit'
pnpm exec vp run --dry-run --json --filter '...{./packages/shared}' --fail-if-no-match build:unit
pnpm exec vp run --cache -vv --dry-run --json '@scope/web#build:unit'
pnpm exec vp run --last-details
```

Place flags before the task. `--json` without a selector lists the workspace tasks; the dry-run returns start prerequisites, nested plans and cache reasons. Assert selected nodes, edges, and exclusions rather than console ordering or timestamps. A production job can run the complete DAG even if local iteration is targeted. If Git-affected selection is required, first specify the comparison base, package ownership, reverse closure, global lock/config invalidation, and rename/deletion handling; test all of them before narrowing CI.

### Persistent tasks and mutating steps

`--parallel` removes package dependency ordering. For watchers, complete finite startup work first, then fan out long-running tasks. Do not make a consumer wait for a never-ending dev server to return. Test initial boot from missing output, edits to a linked library, cancellation and restart; do not translate Turbo's `persistent` or `with` fields directly. Keep watchers, live smokes, deploy/publish, and tasks carrying sensitive output explicitly `cache: false`. Keep verified metadata-generating pack tasks uncached when CI is supposed to execute the generator and compare the manifest every time.

## Cache correctness before enabling it

- By default, Vite Task caches configured tasks, not package scripts. Set root policy deliberately. `--cache` overrides root category defaults, but not an explicit per-task `cache: false`; `--no-cache` is a useful baseline. Watch/dev and transport checks should not acquire a cache merely because they moved into config.
- Start with auto-tracking. Vite Task tracks reads, file probes, directory listings and writes; supported Vite tools add cooperative signals. If adding input patterns, keep `{ auto: true }` unless you are intentionally replacing tracing, and use `{ base: "workspace", pattern: "pnpm-lock.yaml" }` for shared root inputs when needed. An explicit output glob declares what must be restored; verify both files and bytes. Don't blindly paste Turbo `inputs`/ `outputs` globs.
- For generic commands, cached tasks receive a filtered environment. Fingerprint result-affecting values with `cache.env`; `untrackedEnv` passes through values that cannot alter the result. A standard Vite build can report `VITE_*` and `NODE_ENV` cooperatively; only add explicit entries for behavior not reported. Never put secrets in client-visible Vite env or recorded task output.
- tsdown auto-exports can both read and write a tracked manifest. The docs describe post-run fingerprinting for rebuildable inputs, but an unchanged file the tool skips writing may not be captured as an output. Test edits, missing files and export regeneration; don't declare `package.json` an ordinary cache output. For policy/CI no-diff checks prefer uncached pack.
- Do not confuse the pnpm store, Vite Task replay, and GitHub cache archive restoration. Compare elapsed cold/warm times and trace overhead against the raw build. Hosted task-cache archiving and remote replay are experimental in 1.10.0. Remote replay includes logs and artifacts; make its namespace and read/write trust explicit before opting in. Keep developer/test runners out of an unproven shared cache.

### Small experiment before committing a cache policy

1. Put a visible marker in a scratch output. Run cold, rerun unchanged, and via `--dry-run --json -vv` inspect the task's hit and inputs. Verify only the candidate is caching.
2. Remove the declared output, run again, and compare the restored artifact hashes to the cold build. Run a consumer on the restored artifact, not only a line saying “cache hit”.
3. Change source, a shared dependency, a tracked env value, and a relevant lock/config input separately. Require invalidation for each; for result-affecting inputs also require output to change. Undo the mutation and verify where appropriate. Check the actual target OS; a local sandbox that blocks filesystem tracing or a platform with unsupported tracing is not proof of either cache correctness or a broken repository.
4. On CI, repeat from a clean checkout after immutable install. If opting in to saved cache archives after measuring, segregate incompatible OS/architecture/toolchain, restore after dependency installation, and distinguish GitHub archive hits from task fingerprint hits.

Official sources: [Vite Task Run](https://viteplus.dev/guide/run), [Run config](https://viteplus.dev/config/run), [Task caching](https://viteplus.dev/guide/cache), [Automatic tracking](https://viteplus.dev/guide/automatic-data-tracking), [GitHub Actions task cache](https://viteplus.dev/guide/github-actions-cache), [Remote caching](https://viteplus.dev/guide/remote-caching), [Turbo task configuration](https://turborepo.dev/docs/crafting-your-repository/configuring-tasks).
