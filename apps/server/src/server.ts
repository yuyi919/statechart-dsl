import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createApp } from "./app.ts"

const port = Number(process.env.PORT ?? "3001")
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new RangeError("PORT must be an integer from 0 to 65535")
}
const web = fileURLToPath(new URL("../../web/dist/", import.meta.url))
const server = createApp(existsSync(web) ? web : undefined)

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close()
  })
}
server.listen(port, "127.0.0.1", () => {
  const address = server.address()
  if (address === null || typeof address === "string") throw new Error("Expected a TCP address")
  console.log(`Server ready: http://127.0.0.1:${address.port}`)
})
