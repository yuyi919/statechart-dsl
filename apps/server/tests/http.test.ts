import { once } from "node:events"
import { expect, test } from "vite-plus/test"
import { greetingPath, parseGreetingResponse } from "@stateclause/contract"
import { createApp } from "../src/app.ts"

test("HTTP app shares response contracts and keeps unrelated routes distinct", async () => {
  const app = createApp()
  try {
    app.listen(0, "127.0.0.1")
    await once(app, "listening")
    const address = app.address()
    if (address === null || typeof address === "string") throw new Error("Missing TCP address")
    const base = `http://127.0.0.1:${address.port}`
    const query = new URLSearchParams({ name: "  世界  " })
    const valid = await fetch(`${base}${greetingPath}?${query.toString()}`)
    expect(valid.status).toBe(200)
    expect(parseGreetingResponse(await valid.json())).toEqual({
      kind: "greeting",
      message: "Hello, 世界!",
    })
    const invalid = await fetch(base + greetingPath)
    expect(invalid.status).toBe(400)
    expect(parseGreetingResponse(await invalid.json()).kind).toBe("invalid-name")
    expect((await fetch(base + greetingPath, { method: "POST" })).status).toBe(405)
    expect((await fetch(base + "/api/missing")).status).toBe(404)
  } finally {
    app.closeAllConnections()
    await new Promise<void>((resolve) => app.close(() => resolve()))
  }
})
