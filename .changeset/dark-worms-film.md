---
"@stateclause/compiler": minor
---

Use `HostContract.scenarios` to check allowed states, completion and effects before installing a machine. Each supplied scenario runs with offline doubles, so startup and reset checks never call live host handlers.
