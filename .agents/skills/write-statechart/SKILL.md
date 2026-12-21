---
name: write-statechart
description: Guide for writing valid Statechart DSL (.sc) files that compile to XState v5 TypeScript via @starter/statechart-compiler.
---

# Writing Statechart DSL (`.sc`)

Use this skill when authoring or editing `.sc` statechart files in `apps/web/statecharts/` or writing Lanzer / LLM fuzzing campaigns.

## Syntax & Invariants

1. **Nominal & structural types** (top-level or inside `machine`):
   - `newtype OrderId = string` → compiles to single-tagged object `{ _tag: 'OrderId', value: string }` + `OrderId(v)` factory + `OrderId.is(v)`.
   - `data Decision { Approve  Review(reason: string)  Reject(reason: string) }` → compiles to branded discriminated union with `_adt` + `_tag`.
   - `type RiskInput = RiskLevel | OrderId | { manualFlag: boolean } | "bypass" | null` → freely mixes nominal ADTs, newtypes, records, and literals.
   - Never declare `_tag` or `_adt` inside structural `{ ... }` record types.
2. **Machine declarations**:
   - Sections: `context { ... }`, `events { ... }`, `actions { ... }`, `guards { ... }`, `actors { ... }`.
   - Every `machine`, `region`, and multi-child `state` must declare `initial <stateName>`.
   - Terminal states with no outgoing transitions must use `final <name>`.
3. **Pattern-matching rulesets (`ruleset`)**:
   - Prefix arms with `|`, end with `_ => <ValueExpr>` (no arms after `_`).
   - Supports `ctx.x is Data.Variant(binding) where <cond>`, `and`, `or`, `!`, `==`, `!=`, `>=`, `<=`, `>`, `<`.
4. **Transitions**:
   - Direct: `on EVENT [guard(arg)] -> target / action1, action2(arg)`
   - Delayed: `after 24h -> target / action` (units: `ms`, `s`, `m`, `h`)
   - Async invoke: `invoke actor(ctx.id) { onDone -> ok  onError [canRetry] -> retry / inc }`
   - Ruleset match: `on EVENT -> match rulesetName { | Decision.Review(reason) => awaitingApproval / notify(reason) ... }` (must be exhaustive or include `| _ => ...`).

## Compiling in This Workspace

- Compile all web statecharts: `pnpm run compile:statecharts` (or `vp run compile:statecharts`).
- Full build + compile + typecheck + test: `pnpm run verify`.
