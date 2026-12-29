---
"@stateclause/compiler": minor
"stateclause": patch
---

Rules can take one typed business parameter, alone or after the event domain. For `ruleset route(event: BUY, policy: Policy)`, call `route(event, ctx.policy)` from a transition. Pass `arg` to single-table APIs and `args` keyed by table name to `evaluateAll`. Skipped tables consume no arguments. The CLI and MCP reject blank ruleset names, mixed keys and keys for the wrong mode.

**Breaking change for 0.x**. Annotate the complete `collect` result. Change `strategy collect -> string` to `strategy collect -> string[]` for string arms. Use `string[][]` to collect arrays. Public rule signatures must not expose machine-private errors. Move those errors to module scope or use an internal-only event domain.

Omit result annotations for numeric strategies or unambiguous, homogeneous results. Keep both types in `-> T fails E`. The editor shows inferred types, suggests inputs and tracks parameter references.
