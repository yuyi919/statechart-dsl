# Writing a model

A file may contain just shared declarations, one machine or several machines. For standalone rule evaluation keep the machine of interest first. Files directly in one directory share top-level types, services and machine names automatically. Keep those names unique across all three groups. There is no import syntax. A file check can report problems in a referenced declaration. A directory check also examines unrelated files.

## Names and separators

Names are case-sensitive ASCII identifiers matching `[A-Za-z_][A-Za-z0-9_]*`, except for the reserved words below. Use `_id` for a name and `_` for a wildcard. Comments use `//` or `/* ... */`. Whitespace and comments separate tokens. There is no semicolon.

| Role                  | Reserved as identifiers                                                         |
| --------------------- | ------------------------------------------------------------------------------- |
| Declarations          | `machine data newtype type context events actions guards actors`                |
| Control               | `initial state parallel region final entry exit on after invoke onDone onError` |
| Decisions             | `facts ruleset match is where and or not`                                       |
| Literals and wildcard | `true false null _`                                                             |

Paths also admit `facts` as a segment and `type` after a dot, as in `facts.ready` and `event.type`.

The contextual words `Option input output assign choice tags timeout history deep shallow reenter internalEvents emitted raise emit services fails delays error requires guard predicate event if` can serve as names. The same applies to `strategy first collect sum max count`. For example, `ruleset max strategy first -> number { _ => ctx.first }` reads a numeric field named `first`. The old spelling `failure` remains a valid name.

Keep generated TypeScript bindings clear of JS and TS reserved names. Avoid Object prototype keys such as `toString` and `constructor` for states, events, operations and delays. Generation checks additional restrictions beyond parsing.

### Ambiguous operation names

The contextual words `guard` and `predicate` remain usable as names. See [transition guards](execution.md#transition-guards).

In `actions`, `guards` and `delays`, a bare `fails` after a declaration followed by a bare visible type name looks like an illegal clause. Visibility includes built-ins, shared types and private machine types. Given `error Declined`, writing `actions { log fails Declined }` fails even across lines or comments. To declare three names write `actions { log } actions { fails } actions { Declined }`. Split guards and delays the same way. A following declaration with parameters, a guard body or a service requirement does not trigger this ambiguity.

`actions { log requires Audit }` declares one action using a service. Put a bare name `requires` first or last in an action, guard or delay block. Only Actors and actions can request services. Only Actors and first rules can declare `fails`.

## Declarations and types

Put shared declarations before the first machine. Use `services { Shipping Audit }` for logical dependencies. Types may refer forward. Inside a machine the same type syntax defines private names. Keep them distinct from each other and shared types used directly or indirectly. Different machines may reuse private names.

`type` gives a type expression an alias. For example, `type TicketId = string` accepts an ordinary string. Struct and Union describe the shape of the expression on the right. Use `type` for both in source.

`type-alias-cycle` means an alias refers back to itself without a data structure, even through other aliases or a Union. `Awaited` unwraps `Promise` and `PromiseLike`, so `type A = Awaited<Promise<A>>` still cycles. Put recursion in a field, ADT, array or container value. Define `type Tree = { children: Tree[] }` before writing `type Loaded = Awaited<Promise<Tree>>`.

- **ADT** (algebraic data type). `data Route { Queue Escalate(score: number) }` declares a nonempty set of unique variants. Write `Route.Queue` or `Route.Escalate(80)`. Values carry `_adt`, `_tag` and named payload fields.
  A nullary variant such as `Route.Queue` or `Option.None` is a frozen constant within one module or rule bundle. Test host or deserialized values with `is Route.Queue`. A JSON copy has a different identity under `==`.
- **Newtype**. `newtype UserId = string` wraps a value with a distinct identity. Construct `UserId("u1")` and match `UserId(id)`. Its runtime fields are `_tag` and `value`.
- **Struct** (record). `type Row = { id: UserId, note?: string, }` groups comma-separated fields with an optional trailing comma. Keep field names unique and avoid `_adt` and `_tag` in Structs and error payloads.
- **Union**. Separate alternatives with `|` as in `type Problem = Denied | Timeout` or `type Priority = "high" | "low" | 0 | false | null`. The leading `|` is optional. Use parentheses to group the element Union before array suffixes, as in `type Batch = (string | number)[][]`.
- `error Denied(reason: string)` declares a nominal error. `Denied("blocked")` carries `_tag` and `reason`, without `_adt`. Declare `error Timeout` without parentheses, then **construct and match** with `Timeout()`. In `Result.Err(Timeout)` the nested bare name binds any error. A binding named like a visible nullary error is an error if unused and a warning if read. Use `Result.Err(Timeout())` to test for timeout, `Result.Err(_)` to ignore the payload or `Result.Err(problem)` to read it under a distinct name.
- Keep errors appearing in public signatures at module scope, including machine input/output, external events, notifications, actions, guards and Actor success or failure types. A private `error Hidden` leaks even via `type Wrapped = Option<Hidden>` inside `Promise<Wrapped>`. A private error can stay internal to context or internal events. Export shared nominal declarations once to preserve identity.

### Built-in names and arity

Neither file-level nor machine-level `type`, `newtype`, `data` or `error` may redefine any name below, even when unused. This protection applies to type declarations. Fields, actions and events may still use those names.

| Arguments | Names                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| 0         | `string number boolean undefined void unknown never any object bigint symbol Date Error RegExp`                |
| 1         | `Option Promise PromiseLike Array ReadonlyArray Set ReadonlySet Partial Required Readonly NonNullable Awaited` |
| 2         | `Result Record Map ReadonlyMap Pick Omit Exclude Extract`                                                      |

`null` is a literal type. User types take no type arguments. `Array<string>` and `string[]` agree. Nested types such as `Promise<Record<string, Row[]>>` need correct names and arities throughout. Declare a local type for external data instead of writing `SDK.User`. Type-check generated code for remaining compatibility and generic constraints.

### Three ways to represent absence

- `note?: string` permits a missing Struct field.
- `note: string | null` requires the field and permits explicit `null`.
- `note: Option<string>` requires a tagged value, either `Option.Some("text")` or `Option.None`.

These representations never convert automatically. `Option.Some(0)` is present. Nesting `Result<Option<number>, Problem>` distinguishes `Result.Ok(Option.Some(0))`, `Result.Ok(Option.None)` and `Result.Err(Denied("blocked"))`. Use qualified constructors. `Some` and `Ok` carry `value`, `Err` carries `error`. See [Lookup](../examples/lookup.sc).

In CLI JSON, include both tags at every ADT level. For instance, `Result.Ok(Option.Some(0))` becomes `{"_adt":"Result","_tag":"Ok","value":{"_adt":"Option","_tag":"Some","value":0}}`. Use `{"_adt":"Option","_tag":"None"}` for absence.

## Expressions, paths and patterns

A **value** is a literal, a readable path, a constructor with positional value arguments or a runtime numeric expression. Strings use single or double quotes and backslash escapes. Other literals include numbers, `true`, `false` and `null`. There are no object or array value literals, string concatenation, arbitrary function calls, ternaries or `undefined` literal. Supply structured data through inputs or events.

| Read                                        | Available data                                                                          |
| ------------------------------------------- | --------------------------------------------------------------------------------------- |
| `ctx.limit`                                 | Declared context fields. Write `context` as the JSON key for CLI input.                 |
| `event`, `event.type`, `event.report.score` | Current event and declared payload. Check nested shapes in the host as well.            |
| `facts.high`                                | A derived value in facts, rules or branches matching a rule.                            |
| `input.key`                                 | Machine input in context initializers, state input inside its declaring state.          |
| `event.output`, `event.error`               | Invocation completion and failure respectively.                                         |
| `n` in `Route.Escalate(n)`                  | A binding scoped to that branch. A binding named `input` shadows the state input there. |

Use dot paths. In facts and rules, direct path access to `__proto__`, `prototype` or `constructor` fails with `protected-rule-path`. Bind a declared own field with a pattern such as `event.rec is { prototype } => prototype + 1`.

Missing fields in conditions yield `undefined`. If `A(n: number)` and `B` share a rule, guard a numeric result with `event.type == "A" => event.n` and supply a fallback. A provably missing required field warns at the rule read (`missing-event-field`). If a specific [transition guard](execution.md#transition-guards) would necessarily reach such a read, its rule reference is an error (`missing-guard-event-field`).

`facts(event: A | B) { raw = event.n }` is safe for both events. An `on A` match can pass `facts.raw` to a required number slot. An `on B` match cannot. A Struct's own `memo?: string` can still be absent on A. To keep `show(text: string)`, derive `label = event.row.memo` and return `facts.label is string => Option.Some(facts.label)` with `_ => Option.None`. Call `show(text)` only in the `Option.Some(text)` arm. This includes the empty string.

All selected facts run before any arm. For `newtype Count = number`, constructing `Count(event.n)` in a fact fails validation on B, even if a later rule guards its result. Move the constructor into a guarded arm. Timer, completion and invocation guards use eventless rules or pass explicit `Option.None`. The same applies to `choice` rules reached from these transitions or at startup. Match `event.output` in the immediate `onDone` handler. Returning a missing required value still throws even through facts or nested paths. A Union allowing `undefined` permits absence only at that position. `Option.Some(event.n)` still requires a number for `Option<number>`.

A **condition** can use a value, a single comparison (`== != >= <= > <`) or a pattern test. Combine atoms with `!` or `not`, then `and`, then `or` in descending precedence. Use parentheses to group conditions. Keep a binding-producing `is` at the top level and put extra conditions inside `if`, as in `(ctx.route is Route.Escalate(n) if n >= 70 and facts.high) => n`. Grouping preserves the binding and its type. A binding cannot cross an outer `and` or `or` into another operand or the result. Use separate arms for independent alternatives.

Within `if`, a positive `is` test on a captured name narrows it for later terms of a top-level `and` and the same arm's result or arguments. For example, `code is Option.Some(_) and code.value > 0` tests the variant before accessing its payload. Parentheses preserve the chain. Proofs inside `or` or `not` stay there. A fresh property read, another arm or a shadowing binding cannot reuse the proof.

`==` and `!=` compare strictly, using identity for objects. Order two numbers or two strings. Facts, rules and `if` report `incompatible-comparison` when the operands have no compatible types. Compare a number with `ctx.limit` instead of the entire `ctx`. Literal ranges may differ. For unions, one compatible pair suffices, so narrow uncertain inputs with `is` first.

Patterns work recursively in `is` and `match`.

- `_` ignores a value. Literals such as `"blocked"`, `true` and `null` test equality.
- `Route.Escalate(n)` binds by position and `Route.Escalate(score: n)` by field. Use `_` for unwanted positions. Supply arguments in declaration order for positional patterns.
- A top-level name such as `fee` is a constructor reference. To route a number, test a literal, `number` or `_`. To use a calculated payload in an assignment, return a variant such as `Route.Escalate(3.5)` and match `Route.Escalate(n)`.
- `{ score, note }` requires both fields and binds their names. After a record field's colon put a nested pattern, such as `{ score: 0 }`. A bare name here cannot rename a field. Requiring an optional field leaves missing-field cases open.
- In [OfferDesk](../examples/offer-desk.sc), `{ cents, memo } if cents > 0 and memo is string => Reviewing(cents, memo)` skips the condition if the key is missing. An own `memo: undefined` fails the type test. The empty string passes for positive amounts. Keep `memo?: string` on the input and `show(text: string)` on the action.
- A key can be an extra property of a Union member that never declared it. A matching ADT tag on `unknown` also leaves the payload untyped. Capture the value and check it directly, e.g. `{ item: Answer.Present(memo) } if memo is string`.
- `Result.Err(Denied("blocked"))` covers only one reason. Use `Result.Err(Denied(why))` for every reason, then handle the other errors and success cases. Avoid duplicate or shadowed branches.

### Numeric expressions

- Write `0`, `42`, `-1`, `0.5` or `-1.25`. Include digits on both sides of the decimal point. No exponent notation or digit separators. Use `1000` instead of `1_000` and `500ms` instead of `0.5s`.
- Precedence from highest to lowest is unary minus, `* /`, `+ -`, comparison or `is`, `not` or `!`, `and`, then `or`. Binary arithmetic associates left. `8 / 4 / 2` gives 1. Use `-ctx.n` or `-(ctx.n + 1)`. The compact `ctx.n--1` subtracts negative one.
- Calculate in facts, conditions, branch `if`, rule results, `assign` values, transition target arguments, call arguments and final output. Group only numbers in value positions. Keep Boolean grouping in conditions. To route on a calculation, select a rule that returns its result.
- Use numeric literals, never calculations, in literal types and patterns. Context defaults and `initial` arguments can also use negative decimals. Arithmetic and numeric groups are invalid in either position, even inside constructors. Write `Option.Some(-0.5)` in a default, never `Option.Some(1 / 2)`.
- Use finite IEEE 754 double-precision numbers. Negative zero becomes zero. Non-finite literals and statically known zero divisors fail validation. Evaluated operands and each result must be finite numbers. Strings and missing values do not convert. Division by either sign of zero or overflow stops evaluation. Every `sum` and `max` contribution and each running sum must be finite. This includes numbers published in facts, rule results, trace bindings, final outputs and their constructor arguments. Host objects are read on demand.

[Speed](../examples/speed.sc) computes speed from two positions, a scale factor and elapsed time. Run this from the parent of the examples directory.

```sh
pnpm exec stateclause eval examples/speed.sc -i '{"context":{"scale":0.5},"event":{"type":"SAMPLE","previous":10,"current":2,"seconds":2}}' --json
```

Expect `facts.delta` to be −4 and `speed#1` to return 2. Set `seconds` to 0 and `speed#0` returns 0 without dividing. Conditions short-circuit and unused arm results are skipped. Active facts run **before** any arm, so keep the division inside the rule. Omitting `scale` fails in the fact because CLI evaluation skips initializers. On a dynamic numeric error the CLI exits nonzero with `ok: false` and an `error` containing a source location and the rule ID when available.

## Pure decisions

Use `facts { ... }` for common facts and `facts(event: REPORT) { high = event.score >= ctx.limit }` for event facts. Give the same fixed slot to the rule, e.g. `ruleset route(event: REPORT) -> Route`. Use distinct local `events` or `internalEvents` names, never `event.REPORT`, ordinary types or `emitted`. Keep the event slot first. Only an event name or union, optionally wrapped once in `Option<…>`, is valid. Reject `A | null`, `A?` and nested wrappers. Fact blocks take no business argument.

A rule or fact using event facts must have the same domain form and accept a subset of the fact's event names. A rule over `REPORT | RETRY` cannot use a `REPORT`-only fact, even behind `and`. A `REPORT` rule sees both blocks and all common facts. An eventless rule sees only common facts. Each table receives its own projection, even when the batch shares computation. Declare each fact once per machine. Dependencies through `facts.name` are sorted automatically. Forward references work, missing names and cycles fail. Values are recomputed for each evaluation. Store persistent history in context.

Copies retain field names. If `copy = ctx.row` and `Row` declares only `price`, use `facts.copy.price`. The first undeclared field in `facts.copy.prcie` is an error (`unknown-fact-field`). A field declared on just one possible record can still be read. Guard against `undefined` before using it in a required slot.

### Rule inputs

A table may take **one** typed business parameter. Use one record to group fields. Only the table's conditions and results see the name. A pattern binding can shadow it. Avoid `ctx`, `context`, `input`, `facts` and `event` as parameter names. Do not overload tables, nest calls or expose a machine-private `error` through any public signature.

```sc
machine Quota {
  context { limit: number = 5 }
  events { BUY(qty: number) }
  ruleset available(n: number) { n > 0 => true _ => false }
  ruleset within(event: BUY, cap: number) { event.qty <= cap => true _ => false }
  initial Idle
  state Idle {
    on BUY [ruleset available(ctx.limit) and ruleset within(event, ctx.limit)] -> Accepted
  }
  final Accepted
}
```

Pass a business value at the same position in `match` and `choice` selectors. Evaluate it once, before facts. No `facts` or whole `event` as the business value. Use `event.qty` or a visible state input instead. See [external inputs](packaging.md#rule-arguments).

### Results and strategies

Omit the return type only for fixed numeric results or when all arms have one clear primitive, nominal or homogeneous array type. Literals widen. For mixed, optional, null, generic or record results and for `fails`, give the explicit type.

### Optional event domains

Use `ruleset ready(event: Option<GO | AGAIN>) { Some(event) if event.attempt < 3 => true | Some(_) => false | None => false }`. Pass `ready(Option.Some(event))` when all triggers supply a matching event. Pass `ready(Option.None)` deliberately on any trigger. Omitting input never selects `None`.

Only these arm heads drop the `Option.` prefix. In `Some(event)` the name shadows the wrapper inside the arm guard and result. `Some({ attempt })` binds a field and leaves `event` wrapped. For a field absent from some event shapes, use `Some({ attempt }) if attempt is number`. Nested patterns such as `Some({ token: Option.Some(t) })` and `facts(event: Option<GO>) { young = event is Option.Some(e) if e.attempt < 3 }` keep qualified constructors. Only common and compatible optional facts are visible. Outer route arms still see facts for the actual trigger.

An open record can carry a field declared by another member of the union. `Some(e) if e.type == "GO"` selects an event name but does not narrow its union fields. To require both the tag and a field, use `Some({ attempt }) if attempt is number and (event is Option.Some(e) if e.type == "GO")`.

Every strategy requires exactly one unconditional `None` arm. Reject `None if …`, bare bindings and top-level `_`. In `first` also cover all present events with an unguarded `Some(_)` or `Some(name)`. For multi-hit tables `Some(_)` contributes on every present event, even alongside specific hits. On absence, only `None` contributes. In `count` that is 1. Use `sum` with `None => 0` for zero. A present event without hits returns `[]` or `0`. Partial `max` coverage warns.

### Ordinary rule arms

Write `ruleset name strategy first -> T { | condition => value | _ => fallback }`. In `first`, `collect`, `sum` and `max`, put `|` before every condition after the first. The first arm and the final `_` may omit it. Newlines and comments cannot replace the separator. When migrating, check the intended boundary, as in `ctx.n > 0 => ctx.n | -1 == ctx.n => 2 _ => 0`. Each `match` and `choice` arm still allows an optional bar.

Use at least one arm and a unique ruleset name. Only the four strategies with explicit results allow a single trailing fallback. Avoid `rule_contribution` and the prefix `fact_`. In [Triage](../examples/triage.sc), try inputs that satisfy both, one and neither condition.

| Strategy          | Result                                                                                                                                       | No conditional hit without fallback                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `first` (default) | First matching value in source order                                                                                                         | Warning at declaration, throws on a miss, invalid as a choice selector |
| `collect`         | All matching values in order, including duplicates. Write `-> T[]` for `T` arms or `-> T[][]` for array arms. Never use a scalar annotation. | `[]`                                                                   |
| `sum`             | Add matching numbers. The fixed `-> number` can be omitted.                                                                                  | `0`                                                                    |
| `count`           | One unit per matching condition, including repeats. The fixed `-> number` can be omitted.                                                    | `0` and no matched arms                                                |
| `max`             | Largest matching number. The fixed `-> number` can be omitted.                                                                               | Warning at declaration, `0` on a miss                                  |

Write `ruleset count(event: REPORT) strategy count -> number { | facts.high | event.repeat }`. Only the first `|` may be omitted. A newline cannot separate count arms. Never add `=>`, `fails` or a top-level `_`. Patterns such as `is Option.Some(_)` and `if` conditions work. The trace preserves source order, zero-based rule IDs (`count#0`, `count#1`), facts and bindings. Each hit has `result: 1`. To route on the total, use `on REPORT -> match count(event) { 2 => Review _ => Skip }` with those states declared. For weights or a custom default use `sum` with explicit values instead.

For `collect`, `sum` and `max` a wildcard supplies a value **only on a miss**. A collect fallback contributes one array element. Neither fallback nor default competes with a negative maximum. Explicit fallback records a wildcard trace. A default leaves the match list empty.

Only `first` supports `-> T fails E`, equivalent to `-> Result<T, E>`. Each arm must supply the whole Result, for example `Result.Err(Timeout())`, `Result.Ok(10)` or an already typed result. There is no implicit `Ok` wrapping. An `Err` counts as a hit. To collect multiple results use explicit `strategy collect -> Result<T, E>[]`. Rules cannot trigger `onError`.

Continue with [state execution](execution.md) or [CLI checks and diagnostics](../SKILL.md).
