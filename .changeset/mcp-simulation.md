---
"@stateclause/compiler": minor
---

Replay public events and virtual time with `simulate_sc` and check the first divergence with `test_sc` over MCP. Both use the XState v6 simulated clock and data-only bindings. No host code is loaded.

MCP rule evaluation now rejects the same misplaced, mixed or unknown input keys as CLI `eval`. Use `input.context`, `input.arg` for a single rule and `input.args` for a batch.
