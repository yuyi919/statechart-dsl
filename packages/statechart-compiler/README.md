# @stateclause/compiler

Validate StateClause (`.sc`) models, run live XState v6 machines, evaluate rules and generate TypeScript. Includes a CLI, a language server and a stdio MCP server.

Use Node.js 22.22.2+ on the 22.x line, 24.15.0+ on the 24.x line, or 26+. Install the compiler in your project.

```sh
pnpm add -D @stateclause/compiler
pnpm exec stateclause --help
```

Save this model as `light.sc`.

```sc
machine Light {
  events { Toggle }
  initial Off
  state Off { on Toggle -> On }
  state On { on Toggle -> Off }
}
```

```sh
pnpm exec stateclause check light.sc
pnpm exec statechart-cli generate light.sc
pnpm exec stateclause generate light.sc --check
```

`stateclause` and `statechart-cli` run the same CLI. To use `generated/light.machine.ts` in your application, install `xstate@6.0.0-beta.14`. For a directory of cooperating machines, use [`emit-pkg`](https://github.com/yuyi919/stateclause/blob/master/docs/EMIT-PKG.md).

For CI, repeat your `generate` or `emit-pkg` command with `--check` to compare outputs without writing. Exit codes are 0 for a match, 2 for drift (paths on stderr), and 1 for a generation or read error. Directory-wide `generate` also reports orphaned machine files with the compiler header. Use a separate output directory per module. With `--impl`, only the presence of each editable file matters.

## Run a machine from source

Install `@stateclause/compiler` and `xstate@6.0.0-beta.14` as runtime dependencies. In Node.js, read the file above and start an actor. For browser bundles, import the same API from `@stateclause/compiler/browser` and pass the source as a string. No dynamic JavaScript evaluation is required.

```js
import { readFile } from "node:fs/promises"
import { createActor } from "xstate"
import { loadLiveMachine, simulateStatechartSource } from "@stateclause/compiler"

const source = await readFile("light.sc", "utf8")
const loaded = await loadLiveMachine(source, { contract: { events: { Toggle: {} } } })
if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors))
const actor = createActor(loaded.machine).start()
const event = { type: "Toggle" }
actor.send(event)
console.log(actor.getSnapshot().value) // On
actor.stop()

const { trace } = await simulateStatechartSource(source, { steps: [{ event }] })
console.log(trace.map((step) => step.state)) // ["Off", "On"]
```

Pass `actions`, `guards`, `actors`, `delays` and startup `input` as needed. Methods keep their group object as `this`. Dynamic `invoke` accepts Promise callbacks, including when running the machine with `createEffectActor`. Use AOT generation for child machines and native `@xstate/effect` implementations. Dynamic child invocation returns `unsupported-feature`.

`createLiveMachineStore(options)` keeps the last accepted version when an edit fails. A successful `rollback()` supersedes pending edits with `apply-superseded`. With no history it returns `null` and leaves the current actor and pending edits alone. The host controls actor lifetimes across updates and rollbacks.

For an installation check, set `contract.scenarios` to a non-empty array of offline runs. Give each run an optional `initial` expectation and `steps` with events or virtual time advances. For example, `{ event: { type: "Toggle" }, allowedTargets: ["On"], allowedEffects: [] }` requires an active machine in On with no observed effects. Checks cover only the supplied paths and never call live handlers or notify `onRuleTrace`.

Pass `onRuleTrace(step)` to `loadLiveMachine` or `createLiveMachineStore` to observe the rules evaluated by a live actor or XState's `initialTransition` and `transition`. Inspect `step.version`, `step.outcome` and the ordered `step.rules`. Each rule includes its value and `matchedArms` with zero-based IDs such as `route#0`. A guard can evaluate a rule and still decline the transition.

Use `testStatechartSource` to check each step's state, ordered calls and optional ruleset results in process. See the [live machine guide](https://github.com/yuyi919/stateclause/blob/master/docs/LIVE-MACHINE.md) for complete examples.

## Inspect a machine without running it

Use `analyzeStatechartSource` from `@stateclause/compiler` in Node.js or `@stateclause/compiler/browser` in a browser bundle. Pass one self-contained source string. It may include multiple machines, host slots, context and rule tables. Analysis calls no host code.

```js
import { readFile } from "node:fs/promises"
import { analyzeStatechartSource } from "@stateclause/compiler"

const report = await analyzeStatechartSource(await readFile("light.sc", "utf8"))
if (!report.ok) throw new Error(JSON.stringify(report.diagnostics))
if (report.schemaVersion !== 1) throw new Error("Unknown view version")
const [light] = report.view.machines
const start = light.states.find((state) => state.path === light.initial)
console.log(start.transitions[0].target) // On
```

The [read-only view](https://github.com/yuyi919/stateclause/blob/master/docs/XSTATE-COVERAGE.md#只读状态图和规则视图) is JSON-serializable even when `outlineStatechartSource` reports `structure.dataOnly: false`. Use it to inspect declared paths, guards and ordered branches. Only the outline's `dataOnly: true` projection supplies an independent XState definition. A failed analysis returns `view: null` and diagnostics.

## Coding agents

Once the compiler is installed, run `pnpm exec stateclause install-skill` from your project root. It copies the bundled guide, references and examples to `.agents/skills/stateclause/` and prints a prompt you can give your agent. This step works offline without MCP and leaves `AGENTS.md` untouched. Installing the compiler itself, even from a local tarball, requires network access or cached dependencies.

Running it again reuses an identical copy. If the contents differ, move the existing directory aside before reinstalling and compare your edits.

## Integrations

- Launch `pnpm exec statechart-lsp --stdio` from your editor's language client for `.sc` files. Clients supporting `workspace/configuration` can supply [folder-scoped host contracts](https://github.com/yuyi919/stateclause/blob/master/docs/VSCODE.md#按文件检查宿主契约) in `statechart.hostContracts` to check unsaved, self-contained models. Supply only static fields. The editor rejects entries containing `scenarios` with `host-contract-config`. Run offline scenarios in process with `validateStatechartSource`.
- Configure a stdio MCP client to run `pnpm exec statechart-mcp` from the project directory. Use `simulate_sc` to replay public events and virtual time, then `test_sc` to check states, ordered calls and ruleset results. Both take self-contained source and data-only steps. See the [replay examples and limits](https://github.com/yuyi919/stateclause/blob/master/docs/MCP.md).
- In Node.js, import `validateStatechartSource` from `@stateclause/compiler`. In a browser bundle, import it from `@stateclause/compiler/browser`. Both return a promise resolving to a report with `ok` and `diagnostics`.

See the [language guide](https://github.com/yuyi919/stateclause/blob/master/docs/DSL-SYNTAX.md) for syntax and examples.
