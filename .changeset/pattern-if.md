---
"@stateclause/compiler": minor
"stateclause": patch
---

**Breaking change for 0.x**. Write `if` after a pattern in `is`, `match` and `choice`, for example `Option.Some(n) if n > 0 => Positive`. The `legacy-pattern-where` diagnostic and editor Quick Fix identify the word to replace. Keep `state Ready where { value: number }` for state entry constraints. The spelling change preserves binding scope, evaluation order and rule traces.
