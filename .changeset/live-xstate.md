---
"@stateclause/compiler": minor
"stateclause": patch
---

Run and hot-reload XState v6 machines from `.sc` source in Node.js and browsers using `loadLiveMachine` and `createLiveMachineStore`. Validate host contracts and replay events with `simulateStatechartSource` and `testStatechartSource` in process. Scenario assertions can check ordered ruleset results alongside states and calls.

MCP validation, outlines, simulation and tests now share structured diagnostics. The compiler and VS Code editor point out direct comparisons in transition guards and suggest a predicate or a boolean ruleset.
