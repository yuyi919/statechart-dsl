import { readFileSync } from "node:fs"

// src/ and the unbundled dist/ are both direct children of the package root.
export const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string }
