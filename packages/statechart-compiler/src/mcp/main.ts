#!/usr/bin/env node
import * as readline from "node:readline"
import { StatechartMcpServer, type JsonRpcRequest } from "./server.js"

const server = new StatechartMcpServer()

function writeResponse(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Number.POSITIVE_INFINITY,
})

// Serialize incoming stdio requests so responses stay ordered and deterministic.
let queue: Promise<void> = Promise.resolve()

rl.on("line", (rawLine) => {
  const line = rawLine.trim()
  if (!line) return

  queue = queue.then(async () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      writeResponse({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON." },
      })
      return
    }

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      writeResponse({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid Request: expected JSON-RPC object." },
      })
      return
    }

    const response = await server.handleMessage(parsed as JsonRpcRequest)
    if (response !== null) {
      writeResponse(response)
    }
  })
})
