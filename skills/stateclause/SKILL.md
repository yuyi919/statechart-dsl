---
name: stateclause
description: Write, review, debug and validate StateClause (.sc) statecharts and rulesets. Trace facts and matches with statechart-cli, inspect Mermaid diagrams and generate XState v6 TypeScript or standalone packages with child machines and optional Effect bindings.
user-invocable: false
---

# StateClause

Use this directory and the project's local CLI. Run `pnpm exec stateclause --version` first. The examples use pnpm and target XState v6. For another package manager, use its local runner, e.g. `npm exec -- stateclause`. The `statechart-cli` alias also works. With the compiler installed, validation and generation work offline without MCP.

Use a **machine** to describe what can happen next. A state waits for an event, timer or invocation. A transition can update shared context, pass data to the next state and request host work. For a decision that only needs the current snapshot, derive **facts** and select or aggregate results with a **ruleset**. A machine containing only rules needs no states.

## Start with one path

Write down the starting data, one trigger and the observable result. For example, a gate waits for `UNLOCK` and finishes with the supplied name. Save this as `gate.sc` in a fresh directory.

```sc
machine Gate {
  context { holder: string = "" }
  events { UNLOCK(name: string) }
  output: string

  initial Locked
  state Locked {
    on UNLOCK -> Open assign { holder = event.name }
  }
  final Open output ctx.holder
}
```

Run `pnpm exec stateclause check gate.sc`. Expect one validated machine. The final output reads the updated context. To reopen or lock again, use an ordinary state with outgoing transitions in place of the terminal `final` and adjust the output contract.

## Choose the next construct

- Put shared types and services before machines. Put all machine declarations before `initial` and states. Use spaces or newlines between declarations, commas between parameters and no semicolons. See [names, types, expressions and patterns](references/language.md).
- Choose `data` for an **ADT** with tagged variants or `newtype` for a **Newtype** wrapper. Use [`type` aliases](references/language.md#declarations-and-types) for a **Struct** with fields, a **Union** with `|` alternatives or a plain alias such as `type Label = string`.
- Keep data across states in `context`. Read creation `input` during context initialization. Pass temporary values into a parameterized state. See [Ticket](examples/ticket.sc) for `assign`, state input, `where`, `raise` and `emit`.
- Compute with [finite numbers](references/language.md#numeric-expressions). [Speed](examples/speed.sc) scales a signed difference by `0.5` and checks elapsed time before dividing. Keep arithmetic out of `initial` and context defaults.
- Derive a decision with `facts` and a `ruleset`. Declare `facts(event: REPORT)` and `ruleset route(event: REPORT) -> Route` when reading the event, even indirectly. Invoke with `on REPORT -> match route(event)`. For a shared domain write `(event: A | B)`. For [explicit absence](references/language.md#optional-event-domains), use `(event: Option<A | B>)` with `Some(pattern)` and a mandatory unguarded `None`. Call with `Option.Some(event)` or `Option.None`. Never omit or auto-wrap. Rules may take one typed business value alone or after `event:`, e.g. `ruleset permit(event: REPORT, limit: number)` called as `[ruleset permit(event, ctx.limit)]`. Omit parentheses only when there are no slots. [Triage](examples/triage.sc) shows all five strategies. Use `|` before every condition after the first. The first arm and a trailing `_` can omit it. With `strategy count -> number` write only conditions, without `=>` or a fallback.
- Share an identical body with `on A | B -> Next`. Keep each trigger distinct and read only fields valid for every event at the use site.
- Keep model invariants in `predicate positive(n: number) { n > 0 }`. Use `[positive(event.n)]`, never a bare comparison. Predicates take at least one typed argument, capture nothing, return only Boolean and export no narrowing. Prefix **every** host guard with `guard`. Use `[toBe(event.ready, true)]` only as a guard leaf with a field path and an assignable literal.
- Give only replaceable policies a [guard default](references/execution.md#transition-guards). In `guards { online fast(n: number) { n <= ctx.limit } }`, bind `online` and optionally override `fast`. A host returning `false` wins.
- Gate a transition with [pure predicates, host calls and rules](references/execution.md#transition-guards). Write `[guard canRetry and not guard isLocked]` or `[ruleset needsReview and (guard senior or guard override)]`. Each guard rule must be total `first -> boolean` without `fails`. Use `_` on ordinary tables, `Some(_)` and `None` on optional ones.
- Inside `invoke`, [match a transient reply](examples/route-result.sc) with `onDone -> match event.output`. A branch such as `Result.Ok(n) if n > 0 => Approved` needs another arm for nonpositive values. Only unconditional patterns count towards coverage.
- Use `choice` for immediate routing. Make its `first` ruleset total and cover every result in the choice. Choice arms allow `assign` and forbid `/ actions`. [Lookup](examples/lookup.sc) saves the reply because its final states reuse it.
- Use a compound state for a shared lifecycle and `parallel` to wait for independent regions. See [Fulfillment](examples/fulfillment.sc) and [execution and transitions](references/execution.md).
- Use [`emit-pkg`](references/packaging.md) for a [parent](examples/delivery/dispatch.sc) invoking a [child](examples/delivery/courier.sc). Add `--effect` for Effect bindings and a standalone rules entry.

## Check these boundaries before writing

- **Names and types.** Keep `type` and `facts` reserved. The strategy words can be names. Never redeclare built-in types, even inside a machine. A missing field, explicit `null` and `Option.None` need [different types](references/language.md#three-ways-to-represent-absence).
- **Optional values.** Copying a field through `facts` preserves possible `undefined`. For a required string, bind and check `{ memo } if memo is string`, then pass `memo` as in [OfferDesk](examples/offer-desk.sc). Only compatible fact blocks run. Timer, startup and completion paths can use eventless rules or pass explicit `Option.None`.
- **State data.** A transition reads the old context throughout `assign` and its actions. The target sees the patch. `where` only narrows. Preserve state input on a self-transition by omitting arguments, or supply fresh arguments with `reenter`.
- **Pattern bindings.** A bare name such as `fee => Paid` cannot capture a numeric selector. Use a [constructor or record pattern](references/language.md#expressions-paths-and-patterns) to bind a payload, e.g. `Option.Some(fee) => Paid(fee)`.
- **Failures.** Only `first` rulesets accept `-> T fails E`. Return the whole `Result` on every arm. A resolved `Result.Err` takes `onDone`. An Effect Actor defaults to `E = never`. Use `fails unknown` to allow arbitrary business failures. [Parent cancellation](references/execution.md#invocation-and-cancellation) sends neither completion nor error.

## Check the model in layers

The remaining examples assume you copied the supplied `examples` directory into a writable project and run commands from its parent. Keep the directory structure. Each directory is a separate module.

For `eval`, supply the full tagged shape of each variant. For instance, `Option.Some(3)` is `{"_adt":"Option","_tag":"Some","value":3}`. Omitting `_adt` can select the fallback even when `ok` is true.

```sh
pnpm exec stateclause check examples/triage.sc
pnpm exec stateclause validate examples --json
pnpm exec stateclause eval examples/triage.sc -i '{"context":{"limit":70},"event":{"type":"REPORT","score":80,"repeat":true}}' --json
pnpm exec stateclause outline examples/triage.sc --json
pnpm exec stateclause generate examples/triage.sc -d out --impl --mermaid
```

1. **Locate errors.** In `validate --json`, inspect `files[].file` and `diagnostics[]` on each file. Use `severity`, the optional `code`, `message` and one-based `line` and `column` through exclusive `endLine` and `endColumn`. Fix syntax first, then references, types and coverage. Revalidate the whole affected directory. Warnings can coexist with `ok: true`. A directory check skips subdirectories.
2. **Test decisions.** Supply `context` for `ctx`. Pass a public event with `type` and its declared payload. For optional tables use the [tagged Option encoding](references/packaging.md#optional-event-input). Inspect `skipped` for mismatched or absent events in batch results. The CLI evaluates the supplied snapshot without applying initial values. Expect `facts.urgent` true, `results.points.value` 12 and `results.count.value` 2. The same hits give 10 and 2 points but one unit each in `count`. Check `peak` is −2, `labels` contains both labels and `route` selects `Escalate`. With score 69 and repeat false, expect zero points, zero hits, a zero peak, `["normal"]` and `Queue`. Triage deliberately keeps one `max-without-fallback` warning. On a miss, `peak.matchedArms` is empty. Adding `_ => 0` records a wildcard hit instead. Use `-r points` to isolate a rule or `-i @input.json` for saved input. Evaluation uses the file's first machine and runs no transitions.
3. **Review structure.** Inspect `files[].machines[]` for facts, rulesets and states. Expect `Listening`, `Alerted` and `Queued`. Read [`contracts.slots`](references/packaging.md#host-contracts) for typed host operations and child aliases. The separate `structure` projection reports `dataOnly: false` for Triage. Its `UNSUPPORTED_STRUCTURE` and `IMPLEMENTATION_REQUIRED` messages explain projection limits and missing host work. No effects run.
4. **Generate and exercise.** `generate --mermaid` writes `out/triage.mmd` alongside `triage.machine.ts`. `--impl` creates `triage.impl.ts` only if missing. Implement `page`, type-check and send the same event to the live actor. Expect `page(80)` and `Alerted`. For child calls use `emit-pkg` on their module instead. Report which checks ran and distinguish observed behavior from predicted results.

## Repair common failures

| Diagnostic fragment or symptom                                                              | Repair                                                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Cannot redeclare built-in type` (`builtin-type-redeclaration`)                             | Rename the conflicting top-level or private declaration and its uses. Keep actual built-ins such as `unknown` intact. Use the code when available.      |
| `ambiguous-error-binding`                                                                   | Match only `Timeout()`, ignore the payload with `_`, or rename a binding you read and update its uses.                                                  |
| `missing-rule-arm-separator`                                                                | Insert `\|` at the start of the next condition. Check whether a minus sign starts that condition or subtracts from the previous result.                 |
| `static-numeric-expression`                                                                 | Use a literal or move the calculation to a runtime value. Check nested constructor arguments too.                                                       |
| `non-finite-number` or `non-finite-duration`                                                | Check the magnitude of the literal or the duration in milliseconds. Reduce the value or change units.                                                   |
| `numeric-operand` or `Expected a finite number`                                             | Check operand types and actual inputs, including missing fields and overflow. Supply `context` for CLI evaluation.                                      |
| `division-by-zero` or `Division by zero`                                                    | Fix a constant zero divisor. Guard a dynamic divisor before evaluating the division, as in [Speed](examples/speed.sc).                                  |
| `max-without-fallback`                                                                      | Check whether zero is meaningful when nothing matches, especially for negative inputs. Choose a business fallback or preserve the empty trace.          |
| `legacy-pattern-where`                                                                      | Use `if` after the pattern. Keep `state S where { ... }` for entry constraints.                                                                         |
| `pattern-binding-out-of-scope`                                                              | Keep `is` at the top of a rule arm. Move the extra condition into `if`.                                                                                 |
| `possibly-undefined`                                                                        | Check the value or let the receiving slot accept `undefined`. Preserve empty strings with `is string`.                                                  |
| `missing-fact-event-field`, `missing-condition-event-field` or `missing-choice-event-field` | Check the trigger before constructing the value. Move a fact's constructor inside a guarded arm.                                                        |
| `unknown-fact-field`                                                                        | Check the highlighted segment against the original record or single-variant ADT. Fix the spelling or declare the missing field.                         |
| `missing-event-domain` / `fact-event-domain`                                                | Add a fixed `event:` slot. The fact block must accept the entire consumer domain.                                                                       |
| `rule-event-argument` / `rule-event-domain`                                                 | Pass `r(event)` where every trigger fits. For optional rules pass `r(Option.Some(event))` or `r(Option.None)`.                                          |
| `optional-event-pattern` / `optional-event-none` / `optional-event-some`                    | Use only `Some(pattern)` and one unguarded `None`. Cover every present event in `first`.                                                                |
| `rule-input`                                                                                | Check `inputError.expected` and `inputError.path`. Supply the declared event or omit it for an eventless rule.                                          |
| `missing-event-field`                                                                       | Branch on `event.type` before reading a required payload. Check copied facts and individual constructor arguments too.                                  |
| `rule-argument-count`, `rule-argument-type` or `rule-argument-scope`                        | Match the [declared slots](references/language.md#rule-inputs). Use `arg` for single-table eval and `args` by table name for a batch.                   |
| `Guard ruleset` or `missing-guard-event-field`                                              | Use a total `first` rule returning `boolean`, without `fails`, using `_` only for ordinary tables. Check required fields against this specific trigger. |
| `The 'failure' clause was removed`                                                          | Change the Actor or first-rule clause to `fails E` before any `requires`. Preserve identifiers named `failure`.                                         |
| `declarations cannot specify 'fails'`                                                       | Remove an illegal failure clause or [split adjacent declarations](references/language.md#ambiguous-operation-names). Newlines do not disambiguate them. |
| `Choice ruleset 'next' needs a wildcard '_' fallback`                                       | Add `_ => ...` to the selected rule itself, even with exhaustive choice arms.                                                                           |
| `Non-exhaustive choice` or `Non-exhaustive match`                                           | Cover missing values without `if` or end with `_ => FallbackState`. A fallback inside a selector rule only covers its own result.                       |
| `Public contract exposes private error`                                                     | Move the named error to module scope. Trace aliases and nested containers in the public signature.                                                      |
| `Unbound identifier` or missing required value                                              | Check the branch binding and the triggering event. Guard event-specific results by `event.type`.                                                        |
| `Use emit-pkg on the module directory`                                                      | Validate both machines together and [emit the module](references/packaging.md). Selecting a parent with `generate` fails before writing.                |
