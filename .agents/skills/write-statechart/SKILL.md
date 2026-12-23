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
   ```

3. Update the [descriptor](../../../packages/statechart-compiler/statechart.descriptor.yml) if the model belongs in the evaluation corpus. Refresh tracked outputs via the [asset commands](../../../CONTRIBUTING.md#生成物与手工资产) and run `pnpm run verify`.

For changes to the language itself, start with [dsl-syntax-evolution](../dsl-syntax-evolution/SKILL.md).
