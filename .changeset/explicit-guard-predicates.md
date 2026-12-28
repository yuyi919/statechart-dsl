---
"@stateclause/compiler": minor
"stateclause": patch
---

**Breaking change for 0.x**. Prefix every host guard with `guard`. Migrate `[online]` to `[guard online]` and `[allowed(event.id)]` to `[guard allowed(event.id)]`. Rename any constructor named `toBe`. A host guard named `toBe` remains available as `[guard toBe(...)]` and hides the built-in.

Define pure checks with typed parameters, such as `predicate positive(n: number) { n > 0 }`. Use `[toBe(event.ready, true) and positive(event.amount)]` for strict field equality and short-circuit composition. The editor now highlights and completes guard calls, shows signatures, and tracks predicate declarations and references. CLI outlines list user predicates separately from host slots.
