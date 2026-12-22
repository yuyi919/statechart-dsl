import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"

function message(method, params, id) {
  return JSON.stringify({ jsonrpc: "2.0", method, params, id })
}

export function checkMcp(run, bin, guide) {
  const input =
    [
      message(
        "initialize",
        {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "smoke", version: "1" },
        },
        1,
      ),
      message("notifications/initialized", {}),
      message("tools/call", { name: "get_sc_syntax_guide", arguments: {} }, 2),
    ].join("\n") + "\n"
  const [hello, response] = run([bin], input)
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
  assert.equal(hello.id, 1)
  assert.equal(hello.result.protocolVersion, "2025-03-26")
  assert.equal(hello.result.serverInfo.name, "statechart-mcp")
  assert.ok(hello.result.capabilities.tools)
  assert.equal(response.id, 2)
  assert.ok(!response.result.isError)
  const text = response.result.content[0].text
  assert.match(text, /ruleset/)
  assert.equal(text, guide)
}

// LSP uses byte lengths and can send notifications before the initialize response.
async function* frames(stdout) {
  let pending = Buffer.alloc(0)
  for await (const chunk of stdout) {
    pending = Buffer.concat([pending, chunk])
    while (pending.includes("\r\n\r\n")) {
      const start = pending.indexOf("\r\n\r\n") + 4
      const size = /Content-Length: (\d+)/i.exec(pending.toString("ascii", 0, start))
      assert.ok(size)
      const end = start + Number(size[1])
      if (pending.length < end) break
      yield JSON.parse(pending.toString("utf8", start, end))
      pending = pending.subarray(end)
    }
  }
}

export async function checkLsp(cwd, bin) {
  const server = spawn(process.execPath, [bin, "--stdio"], {
    cwd,
    timeout: 20000,
    stdio: ["pipe", "pipe", "inherit"],
  })
  const closed = once(server, "close")
  function send(body) {
    server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }
  try {
    send(message("initialize", { processId: null, rootUri: null, capabilities: {} }, 1))
    let ready = false
    for await (const response of frames(server.stdout)) {
      if (response.id === 1) {
        assert.ok(response.result.capabilities.textDocumentSync)
        ready = true
        send(message("initialized", {}))
        send(message("shutdown", null, 2))
      } else if (response.id === 2) {
        assert.ok(ready)
        assert.equal(response.result, null)
        send(message("exit"))
        assert.equal((await closed)[0], 0)
        return
      }
    }
    assert.fail("LSP ended before shutdown")
  } finally {
    server.kill()
    await closed
  }
}
