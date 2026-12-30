---
"@stateclause/compiler": patch
"stateclause": patch
---

Report `type-alias-cycle` for direct and indirect aliases that TypeScript cannot resolve. Keep recursive fields, ADTs, arrays and container values valid, including recursive Option, Result and Record payloads in generated TypeScript.
