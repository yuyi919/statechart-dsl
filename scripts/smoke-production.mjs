import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"

// Copy only built outputs. Run with no workspace source or installed dependencies.
const root = fileURLToPath(new URL("../", import.meta.url))
const stage = mkdtempSync(join(tmpdir(), "stateclause production-"))
let child
try {
  for (const app of ["server", "web"]) {
    mkdirSync(join(stage, "apps", app), { recursive: true })
    cpSync(join(root, "apps", app, "dist"), join(stage, "apps", app, "dist"), { recursive: true })
  }
  child = spawn(process.execPath, [join(stage, "apps", "server", "dist", "server.mjs")], {
    cwd: stage,
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  })
  const exited = once(child, "exit")
  const lines = createInterface({ input: child.stdout })
  const [ready] = await Promise.race([
    once(lines, "line", { signal: AbortSignal.timeout(8000) }),
    exited.then(([code]) => {
      throw new Error(`Server stopped before listening (${code})`)
    }),
  ])
  const port = /^Server ready: http:\/\/127\.0\.0\.1:(\d+)$/.exec(ready)?.[1]
  assert.ok(port, "Expected a loopback readiness line")
  const get = (path) =>
    fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(5000) })

  const page = await get("/")
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /id="greeting-form"/)
  const menu = html.match(/<details id="more-demos">([\s\S]*?)<\/details>/)?.[1]
  assert.match(menu ?? "", /href="#harbor"/)
  assert.doesNotMatch(menu ?? "", /href="#traffic"/)
  assert.match(html, /href="#traffic"/)
  assert.match(html, /href="#payment"/)
  assert.match(html, /id="harbor-game"/)
  const js = /<script\b[^>]+src="([^"]+)"/.exec(html)?.[1]
  const css = /<link\b[^>]+href="([^"]+\.css)"/.exec(html)?.[1]
  assert.ok(js?.startsWith("/") && css?.startsWith("/"), "Expected built HTML asset references")
  for (const [asset, type] of [
    [js, /javascript/],
    [css, /text\/css/],
  ]) {
    const response = await get(asset)
    assert.equal(response.status, 200)
    assert.match(response.headers.get("content-type") ?? "", type)
    if (asset === css) {
      const map = /url\(["']?(\/assets\/bay-[^"'()]+\.webp)["']?\)/.exec(await response.text())?.[1]
      assert.ok(map, "Expected the bundled harbor map")
      const image = await get(map)
      assert.equal(image.status, 200)
      assert.match(image.headers.get("content-type") ?? "", /image\/webp/)
      assert.ok((await image.arrayBuffer()).byteLength > 0)
    } else {
      await response.arrayBuffer()
    }
  }

  const greeting = await get(`/api/greeting?${new URLSearchParams({ name: "世界" })}`)
  assert.equal(greeting.status, 200)
  assert.deepEqual(await greeting.json(), { kind: "greeting", message: "Hello, 世界!" })
  const invalid = await get("/api/greeting")
  assert.equal(invalid.status, 400)
  assert.equal((await invalid.json()).kind, "invalid-name")
  assert.equal((await get("/api/unknown")).status, 404)
  console.log("Production Web assets, API contract and error path OK")
} finally {
  if (child && child.exitCode === null && child.signalCode === null && child.pid) {
    const exited = once(child, "exit")
    child.kill()
    await exited
  }
  rmSync(stage, { recursive: true, force: true })
}
