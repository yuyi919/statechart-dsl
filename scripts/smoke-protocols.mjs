import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { fileURLToPath, pathToFileURL } from "node:url"
import { join, relative } from "node:path"

function message(method, params, id) {
  return JSON.stringify({ jsonrpc: "2.0", method, params, id })
}

export const ambiguous = `error Timeout
error Denied(reason: string)
machine Check {
  events { REPLY(reply: Result<string, Timeout | Denied>) }
  ruleset expired(event: REPLY) -> boolean {
    event.reply is Result.Err(Timeout) => true
    _ => false
  }
}`

export const routing = `machine Route {
  actors { load: Option<number> }
  guards { allowed locked }
  ruleset fallback -> boolean { _ => true }
  initial Query
  state Query {
    invoke load {
      onDone [guard allowed and not guard locked] -> match event.output {
        Option.Some(n) if n > 0 => Positive
        _ => Other
      }
      onDone [ruleset fallback] -> Other
    }
  }
  final Positive
  final Other
}`

export function checkMigration(report) {
  assert.equal(report.ok, false)
  assert.ok(
    report.diagnostics.some((d) => d.severity === "error" && /failure.*fails/.test(d.message)),
  )
}

export function checkMcp(run, bin, guides, missing, scenario, version) {
  const { source, input, lookup, mermaid } = scenario
  const lamp =
    "machine Lamp { events { ON } actions { lit } initial idle state idle { on ON -> active / lit } state active { after 1ms -> idle } }"
  const steps = [{ event: { type: "ON" } }, { advanceMs: 1 }]
  const idle = { state: "idle", calls: [] }
  const trace = [idle, { state: "active", calls: ["lit"] }, idle]
  const replay = {
    source: lamp,
    initial: idle,
    steps: steps.map((step, i) => ({ ...step, expected: trace[i + 1] })),
  }
  const requests =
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
      ...Object.keys(guides).map((format, index) =>
        message("tools/call", { name: "get_sc_syntax_guide", arguments: { format } }, index + 2),
      ),
      ...(missing
        ? []
        : [
            message(
              "tools/call",
              { name: "validate_sc", arguments: { source: scenario.legacyOrder } },
              "legacy",
            ),
            message("tools/call", { name: "validate_sc", arguments: { source } }, "validate"),
            message(
              "tools/call",
              { name: "validate_sc", arguments: { source: scenario.sharedTypes } },
              "declarations",
            ),
            message(
              "tools/call",
              { name: "outline_sc", arguments: { source: scenario.wrappedQuery } },
              "wrapped",
            ),
            message(
              "tools/call",
              { name: "eval_sc_ruleset", arguments: { source, input, ruleset: "lookup" } },
              "eval",
            ),
            message("tools/call", { name: "compile_mermaid", arguments: { source } }, "diagram"),
            message("tools/list", {}, "tools"),
            message(
              "tools/call",
              { name: "eval_sc_ruleset", arguments: { source, input: { arg: false, args: {} } } },
              "conflict",
            ),
            message(
              "tools/call",
              { name: "simulate_sc", arguments: { source: lamp, steps } },
              "simulate",
            ),
            message(
              "tools/call",
              { name: "test_sc", arguments: { ...replay, maxMachineSteps: 1 } },
              "limited",
            ),
            message("tools/call", { name: "test_sc", arguments: replay }, "test"),
          ]),
    ].join("\n") + "\n"
  const [hello, ...responses] = run([bin], requests)
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
  assert.equal(hello.id, 1)
  assert.equal(hello.result.protocolVersion, "2025-03-26")
  assert.equal(hello.result.serverInfo.name, "statechart-mcp")
  assert.equal(hello.result.serverInfo.version, version)
  assert.ok(hello.result.capabilities.tools)
  for (const [index, [format, guide]] of Object.entries(guides).entries()) {
    const response = responses[index]
    assert.equal(response.id, index + 2)
    const text = response.result.content[0].text
    if (format === missing) {
      assert.equal(response.result.isError, true)
      assert.match(text, new RegExp(format))
    } else {
      assert.ok(!response.result.isError)
      assert.match(text, /ruleset/)
      assert.equal(text, guide, `MCP ${format} differs from source`)
    }
  }
  if (missing) return
  function report(id, ok = true) {
    const response = responses.find((r) => r.id === id)
    assert.ok(!response.result.isError)
    const data = JSON.parse(response.result.content[0].text)
    assert.equal(data.ok, ok)
    return data
  }
  checkMigration(report("legacy", false))
  assert.equal(report("validate").machineName, "Order")
  assert.deepEqual(report("declarations"), scenario.staticReport)
  const slot = report("wrapped").machines[0].contracts.slots[0]
  assert.equal(slot.returnType, "Readonly<Promise<string>>")
  assert.equal(slot.success, "Awaited<Readonly<Promise<string>>>")
  assert.deepEqual(report("eval").results.lookup, lookup)
  assert.equal(report("diagram").mermaid, mermaid)
  const tools = responses.find((r) => r.id === "tools").result.tools.map((t) => t.name)
  assert.ok(tools.includes("simulate_sc") && tools.includes("test_sc"))
  const limited = responses.find((r) => r.id === "limited").result
  assert.equal(limited.isError, true)
  assert.deepEqual(limited.structuredContent, JSON.parse(limited.content[0].text))
  assert.equal(limited.structuredContent.error.code, "step-limit")
  assert.equal(limited.structuredContent.error.step, 1)
  assert.deepEqual(limited.structuredContent.error.limit, {
    kind: "machine-steps",
    used: 2,
    max: 1,
  })
  assert.deepEqual(limited.structuredContent.trace, [idle])
  const conflict = responses.find((r) => r.id === "conflict").result
  assert.equal(conflict.isError, true)
  assert.match(conflict.content[0].text, /both 'arg' and 'args'/)
  for (const id of ["legacy", "validate", "declarations", "wrapped", "simulate", "test"]) {
    const actual = report(id, id !== "legacy")
    assert.deepEqual(actual, responses.find((r) => r.id === id).result.structuredContent)
    if (id !== "simulate" && id !== "test") continue
    assert.deepEqual(actual.trace, trace)
    assert.deepEqual(actual.replay, id === "test" ? replay : { source: lamp, steps })
  }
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
  assert.equal(pending.length, 0, "truncated LSP frame at EOF")
}

export async function checkLsp(cwd, bin, consumer, order, legacyOrder) {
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
    let uri = pathToFileURL(join(cwd, "sample.sc")).href
    const types = pathToFileURL(join(cwd, "types.sc")).href
    const positionOf = (text, name) => {
      const offset = text.indexOf(name)
      assert.notEqual(offset, -1)
      const prefix = text.slice(0, offset).split("\n")
      return { line: prefix.length - 1, character: prefix.at(-1).length }
    }
    const score = { textDocument: { uri }, position: positionOf(consumer, "Score") }
    let step = 0
    let ready = false
    let shutdown = false
    const onOpen = new Set([7, 8])
    for await (const response of frames(server.stdout)) {
      // ChildProcess.close also waits for stdout. Drain trailing notifications
      // after exit instead of suspending the iterator while awaiting close.
      if (shutdown) {
        assert.equal(response.id, undefined, "unexpected response after shutdown")
        continue
      }
      if (response.id === 1) {
        assert.ok(response.result.capabilities.textDocumentSync)
        assert.ok(response.result.capabilities.codeActionProvider)
        assert.ok(response.result.capabilities.documentFormattingProvider)
        ready = true
        send(message("initialized", {}))
        send(
          message("textDocument/didOpen", {
            textDocument: { uri, languageId: "statechart", version: 1, text: consumer },
          }),
        )
      } else if (
        response.method === "textDocument/publishDiagnostics" &&
        relative(fileURLToPath(uri), fileURLToPath(response.params.uri)) === ""
      ) {
        const errors = response.params.diagnostics.filter((d) => d.severity === 1)
        if (step === 0) {
          assert.deepEqual(errors, [])
          send(
            message("textDocument/didOpen", {
              textDocument: {
                uri: types,
                languageId: "statechart",
                version: 1,
                text: "type NewName = number",
              },
            }),
          )
        } else if (step === 1) {
          assert.match(errors[0]?.message, /Unknown type 'Score'/)
          send(message("textDocument/definition", score, 4))
        } else if (step === 2) {
          assert.match(errors[0]?.message, /Unknown type 'Unknown'/)
          send(message("textDocument/didClose", { textDocument: { uri: types } }))
        } else if (step === 3) {
          assert.deepEqual(errors, [])
          send(message("textDocument/definition", score, 5))
        } else if (step === 4) {
          assert.deepEqual(errors, [])
          send(
            message("textDocument/didChange", {
              textDocument: { uri, version: 2 },
              contentChanges: [
                {
                  text: order.replace(
                    "lookup(event: CHECK) ->",
                    "lookup(event: CHECK) strategy sum ->",
                  ),
                },
              ],
            }),
          )
        } else if (step === 5) {
          assert.ok(errors.some((error) => /fails.*first/.test(error.message)))
          send(
            message("textDocument/didChange", {
              textDocument: { uri, version: 3 },
              contentChanges: [{ text: legacyOrder }],
            }),
          )
        } else if (step === 6) {
          assert.ok(errors.some((error) => /failure.*fails/.test(error.message)))
          send(
            message("textDocument/didChange", {
              textDocument: { uri, version: 4 },
              contentChanges: [{ text: ambiguous }],
            }),
          )
        } else if (step === 7) {
          assert.equal(errors.length, 1)
          assert.equal(errors[0].code, "ambiguous-error-binding")
          send(
            message(
              "textDocument/codeAction",
              {
                textDocument: { uri },
                range: errors[0].range,
                context: { diagnostics: errors, only: ["quickfix"] },
              },
              3,
            ),
          )
        } else if (step === 8 || step === 9) {
          if (step === 8) assert.deepEqual(errors, [])
          else assert.ok(errors.some((error) => /Non-exhaustive match/.test(error.message)))
          send(
            message("textDocument/didChange", {
              textDocument: { uri, version: step - 2 },
              contentChanges: [
                {
                  text:
                    step === 8 ? routing.replace("_ => Other", "Option.None => Other") : routing,
                },
              ],
            }),
          )
        } else if (step === 10 || step === 11) {
          if (step === 10) assert.deepEqual(errors, [])
          else assert.ok(errors.some((d) => /Guard ruleset 'fallback'.*wildcard/.test(d.message)))
          send(
            message("textDocument/didChange", {
              textDocument: { uri, version: step - 2 },
              contentChanges: [
                { text: step === 10 ? routing.replace("_ => true", "true => true") : routing },
              ],
            }),
          )
        } else {
          assert.deepEqual(errors, [])
          send(
            message(
              "textDocument/rename",
              {
                textDocument: { uri },
                position: positionOf(routing, "allowed"),
                newName: "permitted",
              },
              6,
            ),
          )
        }
        step++
      } else if (response.id === 4) {
        // An unsaved sibling has removed the definition. Do not navigate
        // to a stale export or to the type use itself.
        assert.equal(response.result, null)
        send(
          message("textDocument/didChange", {
            textDocument: { uri: types, version: 2 },
            contentChanges: [{ text: "type Score = Unknown" }],
          }),
        )
      } else if (response.id === 5) {
        assert.equal(response.result.length, 1)
        assert.equal(
          relative(fileURLToPath(types), fileURLToPath(response.result[0].targetUri)),
          "",
        )
        assert.deepEqual(response.result[0].targetSelectionRange.start, { line: 0, character: 5 })
        // Node leaves '+' intact and Langium encodes it. Exercise different
        // client and server URI spellings, even without Windows drive letters.
        uri = pathToFileURL(join(cwd, "editor", "order+fees.sc")).href
        send(
          message("textDocument/didOpen", {
            textDocument: { uri, languageId: "statechart", version: 1, text: order },
          }),
        )
      } else if (response.id === 6) {
        const edits = response.result.changes[uri]
        assert.equal(edits.length, 2)
        for (const { range, newText } of edits) {
          assert.equal(newText, "permitted")
          assert.equal(
            routing.split("\n")[range.start.line].slice(range.start.character, range.end.character),
            "allowed",
          )
        }
        // A client may format immediately on open, before sibling discovery
        // or the first publishDiagnostics. Exercise the installed LSP over stdio.
        const fresh = pathToFileURL(join(cwd, "format.sc")).href
        send(
          message("textDocument/didOpen", {
            textDocument: { uri: fresh, languageId: "statechart", version: 1, text: routing },
          }),
        )
        send(
          message(
            "textDocument/formatting",
            { textDocument: { uri: fresh }, options: { insertSpaces: true, tabSize: 2 } },
            7,
          ),
        )
        send(message("textDocument/documentSymbol", { textDocument: { uri: fresh } }, 8))
      } else if (onOpen.delete(response.id)) {
        assert.equal(response.error, undefined)
        if (response.id === 8) assert.equal(response.result[0].name, "Route")
        else
          assert.ok(
            response.result.some(
              ({ newText, range }) =>
                newText === "\n    " &&
                range.end.line === 2 &&
                range.end.character === routing.split("\n")[2].indexOf("locked"),
            ),
            "split adjacent guards in the unsaved model",
          )
        if (!onOpen.size) send(message("shutdown", null, 2))
      } else if (response.id === 3) {
        const edits = response.result.map((action) => action.edit.changes[uri][0])
        assert.deepEqual(edits.map((edit) => edit.newText).sort(), ["Timeout()", "_"])
        const { range, newText } = edits.find((edit) => edit.newText === "Timeout()")
        const lines = ambiguous.split("\n")
        const line = lines[range.start.line]
        assert.equal(line.slice(range.start.character, range.end.character), "Timeout")
        lines[range.start.line] =
          line.slice(0, range.start.character) + newText + line.slice(range.end.character)
        send(
          message("textDocument/didChange", {
            textDocument: { uri, version: 5 },
            contentChanges: [{ text: lines.join("\n") }],
          }),
        )
      } else if (response.id === 2) {
        assert.ok(ready)
        assert.equal(step, 13)
        assert.equal(response.result, null)
        send(message("exit"))
        shutdown = true
      }
    }
    const [code, signal] = await closed
    if (shutdown) {
      assert.equal(code, 0, `LSP failed to exit cleanly (${signal ?? code})`)
      return
    }
    const pending = step === 13 ? `, pending open requests [${[...onOpen].join(", ")}]` : ""
    assert.fail(`LSP ended before shutdown at step ${step}${pending} (exit ${signal ?? code})`)
  } finally {
    server.kill()
    await closed
  }
}
