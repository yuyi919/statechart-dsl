import { createServer, type ServerResponse } from "node:http"
import sirv from "sirv"
import { greetingPath, healthPath, type GreetingResponse } from "@stateclause/contract"
import { maxLabelLength, normalizeLabel } from "@stateclause/shared"

function json(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  })
  response.end(JSON.stringify(body))
}

export function createApp(webRoot?: string) {
  const serveWeb = webRoot === undefined ? undefined : sirv(webRoot)
  return createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost")
    if (url.pathname === healthPath || url.pathname === greetingPath) {
      if (request.method !== "GET") {
        response.setHeader("allow", "GET")
        json(response, 405, { error: "Method not allowed" })
        return
      }
      if (url.pathname === healthPath) {
        json(response, 200, { status: "ok" })
        return
      }

      const name = normalizeLabel(url.searchParams.get("name") ?? "")
      const body: GreetingResponse =
        name === "" || Array.from(name).length > maxLabelLength
          ? { kind: "invalid-name", message: "Enter a name of 1–60 characters." }
          : { kind: "greeting", message: `Hello, ${name}!` }
      json(response, body.kind === "greeting" ? 200 : 400, body)
      return
    }

    const notFound = () => json(response, 404, { error: "Not found" })
    if (url.pathname.startsWith("/api/") || serveWeb === undefined) {
      notFound()
      return
    }
    serveWeb(request, response, notFound)
  })
}
