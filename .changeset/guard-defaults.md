---
"@stateclause/compiler": minor
"stateclause": patch
---

Host guards can declare a Boolean default, for example `guards { fast(n: number) { n <= ctx.limit } }`. Omit the binding or replace it entirely with a synchronous function in Pure and Effect. Existing guards without a body remain required.

The editor understands default bodies, `outline --json` marks the optional slots and `generate --impl` skips their stubs. Regenerate the machine and remove existing placeholder callbacks to use the defaults.
