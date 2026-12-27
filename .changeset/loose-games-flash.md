---
"@stateclause/compiler": patch
stateclause: patch
---

Keep state inputs intact when following a dead-end warning. The validator now explains that final states cannot take parameters and suggests keeping the state active or adding a transition.
