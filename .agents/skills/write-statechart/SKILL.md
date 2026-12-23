---
name: write-statechart
description: Guide for writing valid StateClause (.sc) files that compile to XState v6 TypeScript via @stateclause/compiler.
---

# Writing StateClause (`.sc`)

Complete human- and LLM-facing reference: see [docs/DSL-SYNTAX.md](../../../docs/DSL-SYNTAX.md).

## Quick Invariants

1. **Types**: `error`, `newtype`, `data` (discriminated union), `type` (records & mixed unions). Never declare `_tag` or `_adt` inside `{ ... }`.
2. **Machine sections**: `input`, `output`, `context`, `events`, `actions`, `guards`, `actors`, `delays`, `facts` (single-turn acyclic; reference via `facts.<name>`).
3. **Rulesets**: `ruleset <name> [strategy first | collect | sum | max] -> <returnType> { | <cond> => <val>  _ => <fallback> }` (space after `strategy`, no parentheses).
   - `sum` / `max` must declare `-> number`.
   - Put extra conditions in `where` after `is <Pattern>` rather than top-level `and`/`or` when referencing pattern bindings.
   - Put wildcard `_` last (`first` strategy warns if `_` is missing).
4. **Transitions & `match`**:
   - Every nonempty `region`, `machine` with states, and multi-child `state` must declare `initial`; leaf terminal states use `final`.
   - `match` on `strategy first` rulesets must be exhaustive or include `_`.
   - Identifiers inside `MatchArm` actions (`/ action(arg)`) must be pattern-bound, local state parameters via `input.*`, `ctx`/`context`/`event`/`facts`, or a declared `data`/`newtype` name.

5. **Machine data (v6)**. Read machine input only in context initializers. Put `assign { key = value }` between the target and optional actions. Use distinct context keys. Right-hand sides and transition actions read old context. Target entry and final output read updated context. If the machine declares output, provide a result on every top-level final and include at least one. See [PaymentReceipt](../../../examples/models/features/payment-receipt.sc).

6. **State data (v6)**. Supply positional arguments on external entry and static arguments for `initial`. Only the declaring state reads its parameters via `input.*`. Target an active parameterized ancestor or self without arguments to preserve its input and lifecycle. State `where` narrows context fields. Use explicit `assign` to meet the constraint when needed. See [PaymentStatus](../../../examples/models/features/payment-status.sc).

7. **Routing and completion (v6)**. Enter `choice Route { match decide { ... } }` or use `match ctx.amount` for an immediate decision. Evaluate the selector once per visit. A `first` ruleset needs its own wildcard. Cover all results or put `_` last. Each arm must select a target and may pass arguments and an atomic `assign` from the same snapshot. Keep `/ actions` on event match arms or completion transitions. Put `onDone` on a compound state reaching a direct final child or on a parallel state waiting for all regions to finish. Atomic states cannot complete this way. See [PaymentRouting](../../../examples/models/features/payment-routing.sc).

8. **Child machines (v6)**. Use `invoke primary: PaymentFlow(orderId: ctx.id)` for a machine in the same directory. Require named inputs and an acyclic call graph. One alias per binding, one child type per alias. Bind logic under `children` using [emit-pkg](../../../docs/EMIT-PKG.md#按别名绑定子机). Every top-level child final triggers `onDone`, including business failures. Keep positional arguments for local actors.

9. **Control flow (v6)**. Use one `timeout` per state alongside `after`. Omit the arrow for a targetless action or assignment. Put `reenter` after the destination and supply all required state inputs again. A history node needs a non-history sibling fallback. Shallow history restores a direct child, deep history restores the previous descendants. Restored nodes cannot require saved inputs. Use quoted `tags` on states and parallel states. See [DocumentEditor](../../../examples/models/features/document-editor.sc).

10. **Event direction (v6)**. Use `events` for external input, `internalEvents` for `raise`, and `emitted` for `emit`. Only the first two can trigger `on`. Event names must be unique across all three sections. Supply positional payloads, reserve `type` and avoid unbounded internal loops. See [ReceiptNotice](../../../examples/models/features/receipt-notice.sc).

11. **Operations (v6)**. Declare `services { Billing Audit }` at module scope. Actors may add `fails LookupError` before `requires Billing, Audit`. Effect actors default to `E = never` and `R = never`. Allow arbitrary business failures with `fails unknown`. Keep `onError` available for Promise rejections (`unknown`) and Effect defects or self-interruption (`EffectFailure` with Cause). Parent cancellation runs cleanup without a completion or error event. Successful delivery of `Result.Err` goes to `onDone`. Actions may declare `requires` and must handle failures internally. Each Effect implementation may use only listed services. Keep guards and delays synchronous and pure. Declare `delays { retry }` before using `after retry` or `timeout retry`. See [PaymentCheck](../../../examples/models/features/payment-check.sc).

12. **Queries and failures (v6)**. Use `Option.Some(x)` or `Option.None` for lookups. Default or explicit `first` returns `T` for `-> T`. Only `first` accepts `-> T fails E`, equivalent to `-> Result<T, E>`. Return a full result on each arm. Match `Result.Err(Timeout())` for a nullary error. In `Result.Err(Timeout)`, the name binds any error. Declare errors used by public contracts at module scope. See [OrderCheck](../../../examples/models/features/order-check.sc).

When migrating, replace the obsolete `failure E` clause with `fails E` on actors and rulesets. Keep identifiers named `failure` or `fails`.

## Workspace Commands

- Compile all web statecharts: `vp run compile:statecharts`.
- Full build + compile + typecheck + test: `pnpm run verify`.
