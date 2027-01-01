---
"@stateclause/compiler": patch
stateclause: patch
---

Fix language server requests that could wait for the next edit when a file opened. Formatting, document symbols and cross-file editor features now see the completed workspace phase even when requested during its notification.
