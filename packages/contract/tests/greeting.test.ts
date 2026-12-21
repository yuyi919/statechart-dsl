import { expect, test } from "vite-plus/test"
import { parseGreetingResponse } from "../src/index.ts"

test("decodes each supported response", () => {
  for (const kind of ["greeting", "invalid-name"]) {
    expect(parseGreetingResponse({ kind, message: "Hello" })).toEqual({ kind, message: "Hello" })
  }
})

test("rejects malformed and unknown responses", () => {
  for (const value of [
    null,
    {},
    { kind: "greeting", message: 42 },
    { kind: "other", message: "x" },
  ]) {
    expect(() => parseGreetingResponse(value)).toThrow(TypeError)
  }
})
