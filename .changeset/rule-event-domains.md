---
"@stateclause/compiler": minor
"stateclause": patch
---

**Breaking change for 0.x**. Declare `facts(event: A | B)` and `ruleset r(event: A | B)` whenever an event is read directly or through facts. Pass the current event explicitly in `match r(event)` and `[ruleset r(event)]`. Use eventless rules on startup, timers and completion paths. Regenerate TypeScript outputs after migrating.

Direct and traced rule calls now throw `RuleInputError` for invalid event inputs. Omit `event` for context-only evaluation. Read `evaluateAll(input).results` and `.skipped`, or use `reportRule_r` (live `reportRuleset`) for a single report. The editor and `outline --json` expose event domains.
