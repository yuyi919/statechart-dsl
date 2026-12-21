import { expect, test } from "vite-plus/test"
import { normalizeLabel } from "../src/index.ts"

test("normalizes whitespace without changing non-ASCII content", () => {
  expect(normalizeLabel("  你好\t 世界 ")).toBe("你好 世界")
  expect(normalizeLabel(" \n ")).toBe("")
})
