---
"@stateclause/compiler": minor
"stateclause": patch
---

Share a decision table between business events and timeouts with `event: Option<A | B>`. Pass `Option.Some(event)` or `Option.None` explicitly. Only these tables accept top-level `Some(pattern)` and `None` arms. Every strategy requires one unconditional `None`. A missing event still skips event tables in batches and fails a direct call.

The editor recognizes the optional event contract and its pattern bindings. The CLI, generated rules and browser use the same tagged Option input and report invalid payload paths.
