---
name: write-statechart
description: Write or update StateClause .sc examples and test fixtures inside this repository. Locate the workspace CLI, model modules, generated assets and checks.
---

# StateClause models in this workspace

Start with the [portable StateClause skill](../../../skills/stateclause/SKILL.md) for syntax, diagnostics, examples and CLI usage. Maintain language guidance there. This file covers only repository integration.

1. Choose a module under [examples/models](../../../examples/models/) or the test fixture directory. Check its sibling declarations first. See the [example index](../../../examples/README.md) and [syntax manual](../../../docs/DSL-SYNTAX.md).
2. From the repository root, build the local CLI and use it in place of `statechart-cli`. Substitute the affected module or file.

   ```sh
   pnpm run build:packages
   cli=packages/statechart-compiler/dist/cli/main.mjs
   node "$cli" validate examples/models/basics --json
   node "$cli" outline examples/models/basics/traffic-light.sc --json
   node "$cli" eval skills/stateclause/examples/speed.sc -i '{"context":{"scale":0.5},"event":{"type":"SAMPLE","previous":10,"current":2,"seconds":2}}' --json
   ```

   For a rule change, check the value and `matchedArms` on both sides of the boundary. In [Speed](../../../skills/stateclause/examples/speed.sc), expect `speed#1` to return 2. Change `seconds` to 0 and expect `speed#0` to return 0.

   For a pattern change, check [TicketReview](../../../examples/models/features/pattern-if.sc). A nonempty ticket of at most eight characters passes both `if` guards. Preserve the `where` refinement on `Issued`.

   For an event domain change, exercise [ReviewQueue](../../../examples/models/features/rule-event-domains.sc) with `RETRY`. Batch evaluation skips `original`. Single-table `-r original` must fail. Check that eventless guards still work on timers. Replay [BidWindow](../../../examples/models/features/optional-events.sc) with [explicit Some and None inputs](../../../docs/DSL-SYNTAX.md#显式可选事件域). Expect 75 and 80. Missing input must skip the table in a batch and fail a direct call.

   For rule inputs, replay [ReviewDesk](../../../examples/models/features/rule-inputs.sc) using the [two CLI commands](../../../docs/DSL-SYNTAX.md#单一业务输入). Expect `route#1` with `arg`. Omit the event in a batch with only `args.open` and check the two skipped tables.

   For a predicate change, compare guard argument reads in both targets. Keep a traced rule if consumers need individual arm IDs. Check `outline --json` for predicate signatures outside host slots. For `toBe`, verify guard-only placement, an assignable literal, and no new predicate or host slot.

   For guard defaults run `pnpm exec vp test run packages/statechart-compiler/tests/default-guard-actor.test.ts`. In [RefundDesk](../../../examples/models/features/guard-defaults.sc), check that 50 is approved and 51 goes to review with no overrides. Even an always-true host must not approve 1001. Verify `generate --impl` leaves defaulted slots unbound.

3. Update the [descriptor](../../../packages/statechart-compiler/statechart.descriptor.yml) if the model belongs in the evaluation corpus. Refresh tracked outputs via the [asset commands](../../../CONTRIBUTING.md#生成物与手工资产) and run `pnpm run verify`.

For changes to the language itself, start with [dsl-syntax-evolution](../dsl-syntax-evolution/SKILL.md).
