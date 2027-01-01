---
"@stateclause/compiler": minor
---

Add read-only `--check` to `generate` and `emit-pkg` for CI. Exit 2 reports missing, modified and orphaned output paths. Use a dedicated output directory per module for orphan detection with `generate`.
