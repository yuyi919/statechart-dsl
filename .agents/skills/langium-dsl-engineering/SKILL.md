---
name: langium-dsl-engineering
description: Engineering guide for building, evolving, validating, and testing Langium-based DSLs, LSP servers, and TypeScript code generators in this workspace.
---

# Langium DSL Engineering Skill

Use this skill whenever editing `.langium` grammars, `ScopeProvider`, `Validator`, `langium/generate` code generators, LSP entrypoints, or Langium fuzz/evaluation setups.

## 1. Grammar Design & Chevrotain LL(k) Rules

1. **Terminal ordering matters**: Chevrotain lexes in declaration order. Always place more specific terminals before general ones:
   - `terminal Duration: /[0-9]+(ms|s|m|h)/;` MUST appear before `terminal INT returns number: /[0-9]+/;`.
2. **Expression precedence without AST bloat**: Use `infers` + left-factored actions instead of wrapping every precedence level in its own `left=` property:
   ```langium
   RuleExpr infers RuleExpr: RuleOrExpr;
   RuleOrExpr infers RuleExpr:
     RuleAndExpr ({infer RuleBinaryExpr.left=current} op='or' right=RuleAndExpr)*;
   RuleAndExpr infers RuleExpr:
     RuleNotExpr ({infer RuleBinaryExpr.left=current} op='and' right=RuleNotExpr)*;
   ```
3. **Avoid LL(k > 2) ambiguity on shared prefixes**: When two rules share a prefix (e.g. `on EV -> target` vs `on EV -> match ruleset { ... }`), factor the common prefix (`EventTransition: 'on' event=[EventDecl:ID] body=EventTransitionBody;`) so Chevrotain only needs lookahead 1–2.
4. **Typed literals**: Langium strips quotes from `STRING` terminals in its default value converter. Split `Literal` into `StringLiteral | NumberLiteral | BooleanLiteral` so code generators can call `JSON.stringify(lit.value)` safely without guessing types.
5. **Single-assignment properties inside loops**: Never put `prop=Rule` (single `=`) inside a `(...)*` repetition loop; place it outside the loop or use `+=` and validate cardinality in `Validator`.

## 2. Scoping (`DefaultScopeProvider`)

- Always isolate machine-local or module-local symbols (`events`, `actions`, `guards`, `actors`, `rulesets`) to their enclosing container via `AstUtils.getContainerOfType(container, isMachine)`.
- For hierarchical state targets, build a layered `MapScope` in priority order:
  1. Sibling states in the same parent container;
  2. Direct child states (for local transitions);
  3. Qualified paths (`parent.child` / `parallel.region.state`) from the root.

## 3. Static Validation (`ValidationChecks`)

Keep Langium validators focused on high-leverage structural & domain invariants while letting downstream `tsc --strict` handle full structural subtyping:
- **Graph invariants**: missing `initial`, duplicate state names, unreachable states (BFS from `initial`), dead-end non-`final` leaf states, duplicate unguarded transitions for the same event.
- **Type & rule invariants**: reject reserved nominal discriminator fields (`_tag`, `_adt`) in structural record types; warn on unreachable arms after `_`; enforce exhaustiveness on `match` over nominal `data` ADTs and literal unions.
- **Signature checks**: verify argument counts on `ActionCall`, `GuardCall`, and `Invoke`.

## 4. Code Generation (`langium/generate`)

- Use `expandToNode`, `joinToNode`, and `toString` from `langium/generate` for clean indentation.
- **Nominal ADT (`data`)**: Emit a `declare const __NameBrand: unique symbol`, discriminated union with `_adt` + `_tag` fields (prevents collisions when two ADTs are unioned), constructor namespace, and `is<Variant>` type guards.
- **Nominal `newtype`**: Emit a single-tagged wrapper (`{ readonly [__Brand]: true; readonly _tag: 'Name'; readonly value: T }`) + callable factory + `.is()` guard so it stays runtime-distinguishable inside unions with primitives.
- **Target paths**: Resolve sibling targets as `'name'`, child targets as `'.child'`, and cross-hierarchy targets as `'#MachineId.qualified.path'`.

## 5. Testing, Fuzzing & AI Evals

- **Fast parser/codegen fuzzing**: Use deterministic seeded generators (or `fast-check`) against `parseHelper(services)` + `compileMachineToXState` to test hundreds of valid/mutated programs in <1s.
- **Semantic & agent-driven corpus generation**:
  - Use the workspace `fuzz/runner.mjs` (OpenAI / MiniMax / any OpenAI-compatible model) for validate → fix-loop corpus generation with `tsc --strict` grading.
  - For ACP-based benchmarks and campaign specs, integrate [TypeFox/lanzer](https://github.com/TypeFox/lanzer) using `lanzer/campaigns/*.lanzer` and the [standalone StateClause skill](../../../skills/stateclause/SKILL.md), or measure grammar rule coverage with [langium-ai-tools](https://ai.langium.org/langium-ai-tools/).
