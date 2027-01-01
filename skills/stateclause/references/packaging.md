# Generate and run XState v6

Use the [example layout](../SKILL.md#check-the-model-in-layers). Emission produces source. Running it additionally requires the host dependencies. Keep generated files and host code separate. Use a new, empty destination for each output mode.

To check committed outputs in CI, append `--check` to the same `generate` or `emit-pkg` command. The check writes nothing. Exit 0 means the selected outputs match, 2 lists missing, modified or orphaned paths on stderr, and 1 indicates an input, generation or read error. Use a directory input and a dedicated destination for `generate` to detect orphaned machine files. With `--impl`, only the presence of each editable file is checked.

## One machine

```sh
pnpm exec stateclause generate examples/triage.sc --target v6 --impl --mermaid -d out
```

In [Triage](../examples/triage.sc) the only host operation is `page`. Implement it in the editable stub or supply it directly. For a TypeScript host alongside `out` using NodeNext imports and the matching XState peer, try this smoke test.

```ts
import { createActor } from "xstate"
import { implementTriage, rulesTriage } from "./out/triage.machine.js"

const event = { type: "REPORT", score: 80, repeat: true } as const
const input = { context: { limit: 70 }, event }
console.log(rulesTriage.evalRule_pointsWithTrace(input).value) // 12
const actor = createActor(
  implementTriage({
    actions: { page: (score) => console.log("page", score) },
  }),
).start()
actor.send(event) // page 80
console.log(actor.getSnapshot().value) // Alerted
```

### Rule arguments

For [Quota](language.md#rule-inputs), use `{"context":{"limit":5},"event":{"type":"BUY","qty":4},"arg":5}` with `eval -r within` or `rulesQuota.evalRule_within(input)`. For a batch replace `"arg":5` with `"args":{"available":5,"within":5}`. Keys are table names. The CLI rejects mixed keys, `args` with `-r` and `arg` without `-r`. With no event, only `available` needs a value. Missing or invalid active arguments fail before facts, e.g. `args.within`. No partial batch is published. Business parameters do not become facts or pattern bindings.

Use `rulesTriage.evalRule_points(input)` for the weighted result and `rulesTriage.evalRule_countWithTrace(input)` to inspect the same hits with one unit each. A direct or traced call throws `RuleInputError` for a missing, malformed or mismatched event. Use `rulesTriage.reportRule_points(input)` for a single report or `rulesTriage.evaluateAll(input)` for a batch. Check `ok` first. The batch skips incompatible tables before reading their payloads or facts. Inspect `skipped` for expected tags and `results.points?.value` for a hit. Omit `event` for eventless rules. Only public events can be supplied externally. The live equivalents are `reportRuleset("points", input)` and `evaluateAll(input)`.

The event match uses `route(event)` and does not automatically store `points`. Regeneration replaces the machine and diagram files. Review signatures in existing `.impl.ts` files because the CLI preserves them. XState v6 is the only generation target. The `generate` command accepts `--target v6` explicitly or by default.

Pure and Effect share the same [numeric checks](language.md#numeric-expressions). Both plain and traced rule functions throw on division by zero or overflow. The message includes a source location and a rule ID when available. No partial trace is returned. Handle this as an evaluation error outside the Actor's business failure channel.

### Optional event input

For [an optional event domain](language.md#optional-event-domains), set `event` to `{"_adt":"Option","_tag":"Some","value":{"type":"GO","attempt":2}}` or `{"_adt":"Option","_tag":"None"}` without a `value` field. In generated TypeScript use `Option.Some({ type: "GO", attempt: 2 })` or `Option.None`. Omission fails a direct call and skips event tables in a batch. A raw event only selects compatible required domains. Explicit None selects all public optional tables. Invalid tags, malformed wrappers or bad active payloads such as `event.value.attempt` fail the full report.

## Compose a module

Copy [dispatch.sc](../examples/delivery/dispatch.sc) and [courier.sc](../examples/delivery/courier.sc) into the same directory. Validate the directory and generate a package.

```sh
pnpm exec stateclause validate examples/delivery --json
pnpm exec stateclause emit-pkg examples/delivery --name @example/delivery -d delivery-pkg
```

Expect two valid machines and a package with a root entry in `src/index.ts`. The CLI selects all direct `.sc` files in the directory. A file or directory selection for `generate` containing any child call fails before writing. Generating the child file alone is possible if it invokes no children.

- `invoke primary: Courier(id: ctx.id)` names an alias, the child machine and its named input. Supply each child field exactly once in any order. A child without input can use `invoke primary: Courier { ... }`. Local Actors use positional arguments and no alias.
- Keep calls inside the module and avoid direct or indirect cycles. A parent can reuse an alias for the same child or bind multiple aliases independently. Each invocation starts a fresh instance. Stopping the parent or leaving the invoking state stops the active child.
- Any top-level child final completes the call, including a final named Refused. Read `event.output` only if the child declares output. A failed child invocation can report `event.error` of type `unknown`.

With dependencies available, build and pack the plain package in its generated directory.

```sh
(cd delivery-pkg && pnpm install && pnpm run build && pnpm pack --out ../delivery.tgz)
```

Install the tarball and matching peer in a separate host project, e.g. `pnpm add ./delivery.tgz xstate@6.0.0-beta.14` from the tarball's directory. Build runs TypeScript checks and produces JS and declarations. The host imports the installed package.

```ts
import { createActor, toPromise } from "xstate"
import { implementCourier, implementDispatch } from "@example/delivery"

const primary = implementCourier({
  actors: {
    async ship(id, signal) {
      signal.throwIfAborted()
      return "R-" + id
    },
  },
})
const logic = implementDispatch({ children: { primary } })
const parent = createActor(logic, { input: { id: "42" } }).start()
console.log(await toPromise(parent)) // R-42
```

If `ship` rejects, Courier handles it and finishes with `null`. Dispatch still takes `onDone` into Finished. To check cancellation, keep `ship` pending, listen for abort and send CANCEL. Expect Cancelled with `null` and no late completion.

Bind **logic returned by the matching factory** to each child alias. Use the same package instance and entry throughout. Passing a running actor, a different factory's logic or a same-named child from another build fails. Pass `{}` to factories without slots.

## Effect and service identity

The plain package works without service mappings. For an Effect package with no business services, emit all standalone examples together. Directory selection skips the nested delivery module.

```sh
pnpm exec stateclause emit-pkg examples --effect --name @example/support -d support-dual
```

For the delivery module, copy [stateclause.module.json](../examples/delivery/stateclause.module.json) next to both models. It maps the logical service `Shipping` requested by `ship` to the named value `Gateway` in a host package. The supplied `@example/shipping` name and version illustrate the mapping. They suffice to test generation. **Replace them and the export with a real service package before installing dependencies or building.** Regenerate after editing the mapping.

```sh
pnpm exec stateclause emit-pkg examples/delivery --effect --name @example/delivery -d delivery-dual
```

Map every service in `requires` exactly once under `services`. Each entry needs `module` (distinct npm package), `export` (named service value) and `version` (SemVer optionally prefixed with `^` or `~`). Use a consistent version per package. The generated Effect entry re-exports the very same service value as `Shipping`. Define it once in the host package. Recreating it would change service identity.

| Installed entry            | Bindings                                                                                           | Runtime dependencies                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `@example/delivery`        | `implementDispatch`, `implementCourier` with `createActor` from `xstate`                           | `xstate@6.0.0-beta.14`                                                    |
| `@example/delivery/effect` | `implementDispatchEffect`, `implementCourierEffect` with `createEffectActor` from `@xstate/effect` | XState, `@xstate/effect@1.0.0-beta.6`, `effect@4.2.1` and mapped services |
| `@example/delivery/rules`  | Public types, constructors and any exported rule functions                                         | No runtime dependencies                                                   |

The last two entries are added by `--effect`. For this mode expect `src/index.ts`, `src/effect.ts`, `src/rules.ts` and shared private `src/core.ts`. All dependencies must resolve to build it. Consumers of the built root or rules entry can omit Effect and service packages. Use the generated manifest for exact versions.

Always start an Effect root with `createEffectActor` inside `Effect.scoped` and await `join`. TypeScript may accept `createActor` here. A startup error mentioning `createEffectActor` means the host is miswired. Older generated packages could even return a business timeout without running the query.

For a concrete binding, let the host package export `Gateway` as an Effect `Context.Service` whose service is `(id: string) => Effect.Effect<string>`. With the dual package built and installed, provide a test implementation when starting the parent. The child's `ship` operation reads that implementation through `Shipping`.

```ts
import { Effect } from "effect"
import { createEffectActor, join } from "@xstate/effect"
import { implementCourierEffect, implementDispatchEffect, Shipping } from "@example/delivery/effect"

const primary = implementCourierEffect({
  actors: { ship: (id) => Shipping.use((send) => send(id)) },
})
const logic = implementDispatchEffect({ children: { primary } })
const deliver = Effect.gen(function* () {
  const actor = yield* createEffectActor(logic, { input: { id: "42" } })
  return yield* join(actor)
})
const output = await Effect.runPromise(
  deliver.pipe(
    Effect.scoped,
    Effect.provideService(Shipping, (id) => Effect.succeed("R-" + id)),
  ),
)
console.log(output) // R-42
```

### Host contracts

Read `files[].machines[].contracts` from a successful `pnpm exec stateclause outline examples/delivery --json`. Review machine `input` and `output`, then `events`, `internalEvents` and `emitted` with their payloads. Match `slots` by `kind` and `name`. Each actor shows ordered `input`, declared `returnType`, awaited `success`, business `failure` and the `requirements` upper bound. For `Readonly<Promise<string>>`, `success` is `Awaited<Readonly<Promise<string>>>` (`string`). Use `async () => "ok"` or `() => Effect.succeed("ok")` in the respective entry. Bind each `child` by its alias in `name` and look up the target in `machine`. Rules keep `rulesets[].returnType`, including `Result<T, E>` for `-> T fails E`. A file with errors omits contracts.

For a bound XState logic value `logic`, use `type Logic = typeof logic` and import `InputFrom`, `OutputFrom`, `EmittedFrom` and `SendableEventFromLogic` from `xstate`. Use `SendableEventFromLogic<Logic>` for `actor.send`. The broader `EventFrom<Logic>` can include internal events. Apply your own authorization to external commands.

- Plain Actors receive positional arguments and a final `AbortSignal`. Return a Promise and pass cancellation through to the underlying work. Narrow rejection values from `unknown`. Even with `--effect`, the Pure root checks success values but cannot constrain Promise rejection types or service use.
- Effect Actors receive only the declared business arguments and return `Effect<Success, E, R>`. Omitting `fails` sets `E = never`. Handle failures locally or explicitly declare `fails Offline` or `fails unknown` before `requires`. An unhandled `Effect.fail(Offline())`, defect or self-interruption reaches `onError` with the original Cause inside `EffectFailure<E>`. A successful Effect returning a Result error takes `onDone`.
- `requires Shipping, Audit` permits those services without requiring both to be used. Omission sets `R = never` for business services. Parent requirements combine still-unmet dependencies across implementations and child aliases. Captured values and internally provided services can bypass the need for an external dependency. This check does not enforce access control. Provide them to the scoped Effect program that creates and joins the actor. With the listed adapter version, keep invocation paths at most ten edges deep, counting the last Actor call.
- Actions and guards receive positional arguments followed by a read-only scope with context and event when context is declared. Plain actions return `void`. Effect actions may also launch `Effect<void, never, R>` in the background. For awaited or recoverable work, invoke an Actor. Bind the individual host guards in a composition to synchronous Boolean functions. A `[ruleset name]` guard runs the compiled rule directly and needs no host binding. Named delays return milliseconds synchronously, e.g. `delays: { deadline: () => 4000 }`. Neither guards nor delays declare failures or service requirements.

A guard with `optional: true` in `contracts.slots` has a default. Pure and Effect select an implementation per slot when binding the machine. An omitted or `undefined` override selects the default. In a mixed group provide every required guard. With only defaulted guards you can omit `guards` and still pass the implementation object, e.g. `implementDesk({})`. `generate --impl` skips optional stubs. Remove any existing placeholder before relying on a new default.
For state inputs inspect `snapshot.getInputs()["Ticket.Checking"]` while that state is active. In [Ticket](../examples/ticket.sc) it exits within the CLAIM turn. Once assigned, use `snapshot.matches("Assigned")` on the same snapshot to narrow `snapshot.context.owner` to a string.

To regenerate a package reuse its name, mode and destination. The generator checks ownership and hashes in `.stateclause.json` and rejects modified managed files or symlink paths. If changing mode or preserving edits, generate into a fresh directory and compare. Leave the manifest and generated sources intact. Rebuild before consuming changes.
