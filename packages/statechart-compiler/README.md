# @stateclause/compiler

Validate StateClause (`.sc`) models, evaluate rules and generate XState v6 TypeScript. Includes a CLI, a language server and a stdio MCP server.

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
```

`stateclause` and `statechart-cli` run the same CLI. To use `generated/light.machine.ts` in your application, install `xstate@6.0.0-beta.14`. For a directory of cooperating machines, use [`emit-pkg`](https://github.com/yuyi919/stateclause/blob/master/docs/EMIT-PKG.md).

## Coding agents

Once the compiler is installed, run `pnpm exec stateclause install-skill` from your project root. It copies the bundled guide, references and examples to `.agents/skills/stateclause/` and prints a prompt you can give your agent. This step works offline without MCP and leaves `AGENTS.md` untouched. Installing the compiler itself, even from a local tarball, requires network access or cached dependencies.

Running it again reuses an identical copy. If the contents differ, move the existing directory aside before reinstalling and compare your edits.

## Integrations

- Launch `pnpm exec statechart-lsp --stdio` from your editor's language client for `.sc` files.
- Configure a stdio MCP client to run `pnpm exec statechart-mcp` from the project directory. Use `simulate_sc` to replay public events and virtual time, then `test_sc` to check states and ordered calls. Both take self-contained source and data-only steps. See the [replay examples and limits](https://github.com/yuyi919/stateclause/blob/master/docs/MCP.md).
- In Node.js, import `validateStatechartSource` from `@stateclause/compiler`. In a browser bundle, import it from `@stateclause/compiler/browser`. Both return a promise resolving to a report with `ok` and `diagnostics`.

See the [language guide](https://github.com/yuyi919/stateclause/blob/master/docs/DSL-SYNTAX.md) for syntax and examples.
