# State execution

Start by choosing where each value lives. A machine owns a context for its lifetime. A particular visit to a state can have its own input. An event carries data for one transition. An invoked Actor reports its eventual result through a completion event.

## Machine shape

1. Inside `machine Name { ... }`, put types, `input`, `output`, `context`, `events`, `internalEvents`, `emitted`, `actions`, `guards`, `actors`, `delays`, `predicate`, `facts` and `ruleset` declarations first. Order within this part is flexible. Give each operation a unique name within its kind. Use whitespace between declarations and commas between typed parameters.
2. Write `initial Ready` before hooks and states. It must name a direct child. Machines with states and nonempty regions require it. Use explicit initials in compound states too. They are required for multiple children and for a single child needing input. History nodes do not count.
3. Use `state` to wait, `choice` to route immediately, `parallel` to run regions together and `final` to finish. Keep sibling names unique. For transition targets, lookup starts with siblings including self, then direct children of the owning ordinary state. Full paths from the machine root include region names, e.g. `Active.Work.warehouse.Packing`. Omit the machine name. Top-level targets are also visible.

At most one `input { id: string member: boolean }` and one `output: string | null` are allowed. The host supplies required machine input. Read it only during initialization, e.g. `context { id: string = input.id }`. Each instance gets fresh context. Direct `string`, `number`, `boolean` fields default to `""`, `0`, `false`. Types permitting `undefined` including through aliases can default to it. Give other fields explicit values from literals, constructors or input. Missing initialization can fail at generation.

Declaring output requires at least one top-level final. Give **every** top-level final a compatible value such as `final Booked output ctx.receipt`. Omit output for nested finals and machines without a declared output. A final has no body or hooks. Read the host snapshot's output when its status is `"done"`.

## Transitions and snapshots

Read `on CLAIM [guard allowed(event.name)] -> Assigned(event.name) reenter assign { owner = event.name } / audit(event.name)` left to right. Most parts are optional.

- List distinct public or internal events after `on`. Use `on SAVE | RETRY [ruleset ready and guard allowed(event.by)] -> Saving` only when both provide a compatible `by`. A shared body can also be targetless or use `-> match`. It expands in place, preserving each `event.type`. If a field is missing or optional for one event, split the handlers or prove the value available inside the rule before using it. For the same trigger, try transitions in order. Put one unguarded alternative last. An unhandled event can bubble to a parent.
- A destination takes positional arguments, then optional `reenter`, one patch and a comma-separated action list. Call zero-argument operations by name, e.g. `entry log, notify` or `exit cleanup`. Match declared arity. Use `/ audit(event.name)` on an edge. In `-> Review(ctx.total / 2) / log, audit(ctx.total)` the first slash divides and the second starts the action list.
- Omit the entire arrow and destination for a targetless effect, e.g. `on EDIT assign { dirty = true } / log`. It preserves active children and timers. Use this for direct events, timers, container completion or invocation branches. Every match or choice arm needs a target.
- In `assign { a = ctx.b, b = ctx.a }`, each left side is a distinct top-level context field. All right sides, target arguments, transition action arguments and the action's `scope.context` read the **old snapshot**. A single shallow patch swaps the values and preserves other fields. Destination entry and final output read the **new snapshot**. To audit a new receipt on the same edge use `audit(event.output)`. Reading a just-written field there can produce an old-value warning.

### Transition guards

Use one pair of brackets before the effect on a direct event transition, `after`, `timeout`, container `onDone` or an invocation branch. For `on EVENT -> match` use arm `if` conditions instead. Use named leaves only. No bare paths, literals or inline comparisons. See [Fulfillment](../examples/fulfillment.sc).

- **Pure predicates.** Declare `predicate stale(sent: number, today: number) { sent != today }` in a machine. Require one or more explicitly typed parameters (unions allowed). Use strictly Boolean conditions, local bindings, constructors and acyclic calls to other predicates. Pass all dependencies explicitly. No implicit `ctx`, `context`, `event`, `input` or `facts`, host or rule calls, constructor collisions or host overrides. Use predicates in runtime expressions including facts, `if`, results, assignments, outputs and arguments, never in initializers or patterns. No narrowing or separate evidence escapes. In `[stale(event.day, ctx.day) or not guard alive(event.by)]` both arguments are evaluated left to right exactly once before the body. A stale command skips even the read of `event.by`.
- **Field equality.** `toBe` is a built-in guard leaf. Compare a visible field path to an assignable string, finite number (including negative), Boolean or null literal. Reject `"Dusk"` on a `"Night" | "Day"` field. No `any`, `unknown`, `undefined` literal, computation, grouped arguments or nested use. The field is read once if reached. Missing and undefined never match null. No narrowing. Predicates and constructors cannot be named `toBe`. A same-named host requires `[guard toBe(...)]` or `[guard toBe]` for zero arguments and hides this built-in.
- **Host calls.** Declare synchronous Boolean guards in `guards`. Write `[guard canRetry and not guard isLocked]` or `[(guard owner or guard admin) and !guard isLocked]`. Parentheses group calls. `!` and `not` bind equally, then `and`, then `or`. Evaluate left to right and short-circuit. Each reached occurrence runs once, including repeats. A skipped call does not evaluate its arguments. Pass [numeric expressions](language.md#numeric-expressions) as arguments, e.g. `[guard ok(1 / 2)]`. Brackets alone cannot enclose a comparison. Always use the `guard` prefix. Migrate `[online]` to `[guard online]`. A bare call sharing a host name is an error. Use `[guard guard(true)]` for a host named `guard`.
- **Replaceable defaults.** In `guards { accepting { not ctx.paused } fast(n: number) { n <= ctx.limit } }` write `[guard accepting and guard fast(event.amount)]`. Omit empty parentheses in the declaration. A default must return Boolean. Use parameters, local pattern bindings, machine-level `ctx` before the transition, constructors and pure predicates. Pass event or state input fields explicitly. No ambient `event`, `input` or `facts`, no host or rule calls and no `toBe` inside the body. A [host function](packaging.md) replaces the whole default, even when it returns `false` or throws. Keep non-negotiable checks in the model. Standalone rule evaluation never runs guards.
- **Rule operands.** Use `[ruleset canResume]` without slots, `[ruleset permit(event)]` with an event slot, or `[ruleset permit(event, ctx.cap)]` with both slots. Combine it with other leaves, e.g. `[!ruleset stale and (guard owner or guard admin)]`. Choose a local `first` rule (default or explicit) returning `boolean`, without `fails`. End ordinary tables with `_` even if other arms cover every input. [Optional tables](language.md#optional-event-domains) require full Some coverage and a separate None arm. Each reached reference runs once. Skipping a rule also skips its facts. Other operands and actions cannot use the rule's bindings or `facts`.

The first check skips the amount test on an unconfirmed request.

```sc
machine Approval {
  events { SUBMIT(ready: boolean, amount: number) }
  predicate positive(n: number) { n > 0 }
  initial Open
  state Open {
    on SUBMIT [toBe(event.ready, true) and positive(event.amount)] -> Approved
  }
  final Approved
}
```

Event guards receive the declared public or internal event. Use eventless rules or explicitly pass `Option.None` on timers, startup, container completion and invocation handlers. A required event slot takes the current `event` in all guard, match and choice calls. When passing `event` or `Option.Some(event)` every incoming trigger must fit the domain, including through chained choices. Check outer arm facts against the actual incoming events. An eventless rule can still take a business value, e.g. `onDone [ruleset positive(event.output)]`. Never forward a lifecycle tag as `event.type`. To inspect the actual invocation payload use a predicate, a host guard such as `onDone [guard valid(event.output)]` or `onDone -> match event.output`. Check that each required field exists for the trigger. The CLI can evaluate a rule but cannot run host calls or take transitions.

### State input and constraints

Declare parameters on ordinary states, e.g. `state Failed(reason: string) { entry explain(input.reason) on RETRY -> Pending }`. Pass all arguments in order on external entry, e.g. `-> Failed(event.reason)`. Initial arguments must be static, as in `initial Pending("USD")`. Do not read context, events or input there. Enter parameterized ancestors explicitly before their children.

State input lasts until exit and is visible only within the declaring state. Children do not inherit it. Ordinary self-transitions and transitions back to an already active parameterized ancestor take **no fresh arguments**. They retain input and do not restart that state's hooks or invocation. A retained parameterized ancestor keeps its active children. To replace the reason, write `-> Failed(event.reason) reenter`. Reentry repeats exit and entry and requires all arguments. A plain compound self-target can reset children, so prefer a targetless effect when they must stay active. Avoid `reenter` on choices and history.

A leaf with no outgoing transitions can remain active and keep its input despite the `dead-end-state` warning. A `final` state cannot take arguments.

Write `where { owner: string }` after optional state parameters to narrow an existing context field such as `owner: string | null`. This constrains the context and performs no write or guard check. Supply a compatible value initially or in the incoming patch. Every update must satisfy every still-active state's constraints. In [Ticket](../examples/ticket.sc), removing the write on `CONFIRM` would leave the owner nullable.

## Three places to match

| Form                                                                                                  | When it runs                                                                          | Arm capabilities                                                        |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `on REPORT -> match route(event) { Route.Queue => Queued \| Route.Escalate(n) => Alerted / page(n) }` | On receipt of one event. Selector is a ruleset name.                                  | Target arguments, reentry, assignment and actions using branch bindings |
| `onDone -> match event.output { Option.Some(n) if n > 0 => Found(n) \| _ => Missing }`                | On successful invocation. Read the Actor result or a child machine’s declared output. | Target arguments, reentry, assignment and actions using branch bindings |
| `choice Decide { match ctx.ready { true => Send \| false => Wait } }`                                 | Immediately on entering the node. Selector is a ruleset name or a `ctx.` path.        | Target arguments and assignment. No `/ actions` or `reenter`.           |

Evaluate the selector once per decision. After a pattern matches, check its optional `if` condition. A false condition continues to the next arm. The first passing arm wins. Its pattern binds names in the condition and right side. An inner `is` binds names only in its own `if`. Read `facts` only with a ruleset selector.

Pass the captured value you checked. In [OfferDesk](../examples/offer-desk.sc), `memo is string` makes `Reviewing(cents, memo)` safe. Reading `event.offer.memo` again loses the proof. The same [narrowing rules](language.md#expressions-paths-and-patterns) apply to rule results, successful invocations and choices.

For an optional numeric field in a successful reply, `Result.Ok({ battery }) if battery is number => Accepted(battery) / registerBattery(battery)` passes the same checked number to the state and the action. Follow it with `Result.Ok(_) => ManualReview` for a missing or undefined reading, and cover `Result.Err(_)` separately.

Use `choice` for immediate routing on entry. Eventless `always` transitions are a non-goal. `after 0ms` still schedules a timer.

Cover the whole result, including partial payloads, with unconditional arms. A guarded wildcard such as `_ if ctx.ready` cannot prove coverage. Use a last `_` for open domains. A choice using a `first` ruleset requires full coverage on the table itself (`_` for ordinary tables, full Some coverage plus None for optional tables). Ensure choice chains have an exit and can reach it. Initial choices and completion routes may have no business event payload.

[RouteResult](../examples/route-result.sc) uses the reply only to pick a branch. Write exactly `event.output` after `match`. A leading `onDone [guard allowed]` checks the guard before matching. This form is unavailable on `onError`, on container completion or when the invoked child has no output.

[Lookup](../examples/lookup.sc) needs the reply again in its final output. It saves `event.output` with `assign` on the way to a choice. Its selector reads the updated reply. A resolved `Result.Ok(Option.Some(0))` reaches Found, `Result.Ok(Option.None)` reaches Missing and `Result.Err(Timeout())` reaches Expired. A rejected Promise reaches Unavailable. Run those cases with a mock `query`, synchronous `explain` and a `deadline` returning milliseconds.

## Events and work

- `events { CLAIM(name: string) }` accepts `actor.send({ type: "CLAIM", name: "Lee" })` from the host.
- `internalEvents { CONFIRM(name: string) }` accepts `raise CONFIRM(input.name)` from the machine. Raised events run in queue order after the current transition, before the next external event. Avoid unconditional raise loops.
- `emitted { Claimed(name: string) }` allows `emit Claimed(event.name)` to notify host listeners registered with `actor.on("Claimed", listener)`. It triggers no local transition.

Keep names unique across all three protocols. Reserve `type` for the event tag. Use ordered arguments for payloads and omit parentheses when empty. Mix host actions, `raise` and `emit` in hooks or action lists. A call like `emit(id)` invokes a host action named `emit`. Hook payloads can be missing. Timers and container completion do not supply business event fields.

In [Ticket](../examples/ticket.sc), subscribe before starting. One CLAIM raises CONFIRM on entry to Checking. The machine ends the turn in Assigned, emits Claimed and displays Lee. UPDATE with name Asha reenters Assigned and displays Asha. CLOSE finishes.

### Invocation and cancellation

Declare `actors { lookup(key: string): Promise<Reply> fails Problem requires Billing, Audit }` with visible types and services. Use positional arguments in `invoke lookup(ctx.key) { onDone -> Routed assign { reply = event.output } onError [guard retryable] -> Waiting onError -> Failed }`. Order guards before fallback branches. Invocation starts on entry. Retrying with a plain self-target will not start a fresh invocation. Use explicit reentry or a waiting state.

Successful delivery, including **Result.Err**, selects `onDone`. Promise rejection exposes `event.error` as `unknown`. Effect failures, defects and self-interruption reach `onError` through `EffectFailure<E>` even when business failures are excluded. Omitting `fails` gives `E = never`. Use `fails unknown` for unrestricted business failure. Parent cancellation on exit or stop cleans up the invocation and delivers neither `onDone` nor `onError`. See [child and host bindings](packaging.md).

## Time, nesting and history

An ordinary state may have several `after` transitions and at most one `timeout`. Both start on entry, cancel on exit and reset on reentry. Use `after 500ms / warn`, `timeout 4m [guard expired] -> Paused` or `delays { retry deadline }` with `after retry -> Request` and `timeout deadline -> Expired`. Duration units are `ms s m h` attached to unsigned digits. A named delay is a synchronous host calculation on entry, referenced without parentheses. Its guard runs once at expiry. Put timeouts on the state outside the invocation.

On `after` expiry, guards, actions and state hooks see an event type of `xstate.after.<delay>.<statePath>`. The delay is in milliseconds or uses the declared delay name. The path starts with the machine name, as in `xstate.after.5.Clock.top.a`.

A compound state completes at its own direct final. A parallel node contains one or more named regions and completes when all regions finish. Use `onDone [guard ready] -> Next / notify` on either container, with an unguarded fallback last. Atomic states cannot declare container completion. This trigger carries no invocation output. On ordinary or parallel states `tags "busy", "visible"` enables snapshot queries such as `hasTag("busy")`.

Declare `history shallow page -> Draft` or `history deep last -> Work` inside a compound state or region. Require a same-level non-history fallback for first use. History restores nodes, leaving context as it is. It cannot recover state inputs. Shallow history restores a direct child and uses its normal initial descent. Its directly restorable children must be parameterless. Deep history restores descendants, all of which must be parameterless. Respect ancestor inputs and all possible restored constraints.

In [Fulfillment](../examples/fulfillment.sc), bind `canPause` to return true and `isLocked` to return false. Send PACK, PAUSE, then `{ "type": "RESUME", "approved": false }`. The machine stays paused. With `approved: true`, deep history restores Packed and Printing. LABEL completes both regions, calls `notify` and enters Ready. ARCHIVE finishes the container and the machine. With shallow history the Work regions start over and need PACK again.
