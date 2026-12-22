import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

test.each([
  "machine M { initial a state a { after 1s -> b } final",
  'machine M { initial a state a { after 1s -> b("failed") } state (reason: string)',
])("an unfinished state name does not break target resolution in %s", async (source) => {
  const report = await validateStatechartSource(source)
  expect(report.ok).toBe(false)
  const messages = report.diagnostics.map((d) => d.message)
  expect(messages.join("\n")).not.toMatch(/has no name|State 'undefined'/)
  expect(messages).toContainEqual(expect.stringMatching(/resolve.*'b'/i))
})
