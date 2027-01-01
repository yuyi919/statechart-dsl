// Exercise real folder-scoped settings and unsaved edits in the untrusted
// multi-root development host, isolated from the user's editor profile.
const assert = require("node:assert/strict")
const fs = require("node:fs")
const { commands, ConfigurationTarget, Range, Uri, window, workspace } = require("vscode")

module.exports = async function checkHostContracts(until, errors) {
  const file = "host-contract/policy.sc"
  const source = "machine Policy { actions { save(value: number) } initial Ready final Ready }"
  const [left, right] = workspace.workspaceFolders.map((folder) => {
    const dir = Uri.joinPath(folder.uri, "host-contract")
    fs.mkdirSync(dir.fsPath)
    const uri = Uri.joinPath(folder.uri, file)
    fs.writeFileSync(uri.fsPath, source)
    return uri
  })
  function set(uri, contract) {
    return workspace
      .getConfiguration("statechart", uri)
      .update(
        "hostContracts",
        contract ? [{ file, contract }] : undefined,
        ConfigurationTarget.WorkspaceFolder,
      )
  }
  const issue = (uri, code) => until(() => errors(uri).find((d) => d.code === code), code)
  const clear = (uri) => until(() => !errors(uri).length, "clear contract")
  await set(left, { initial: null })
  await set(right, { exact: true, actions: {} })
  const a = await workspace.openTextDocument(left)
  const b = await workspace.openTextDocument(right)
  const editor = await window.showTextDocument(b)
  assert.equal(a.getText((await issue(left, "host-initial")).range), "Ready")
  assert.equal(b.getText((await issue(right, "host-slot")).range), "save")
  await set(right, { actions: { save: { input: [{ name: "value", type: "number" }] } } })
  await clear(right)
  const at = source.indexOf("number")
  assert.ok(
    await editor.edit((edit) => {
      edit.replace(new Range(b.positionAt(at), b.positionAt(at + 6)), "string")
    }),
  )
  assert.equal(b.getText((await issue(right, "host-slot")).range), "string")
  assert.equal(b.isDirty, true)
  await commands.executeCommand("undo")
  await clear(right)
  assert.equal(b.getText(), source)
  assert.equal(fs.readFileSync(right.fsPath, "utf8"), source)
  await set(right, { guards: { enabled: { optional: 1 } } })
  assert.match((await issue(right, "host-contract-config")).message, /guards.enabled.optional/)
  assert.deepEqual(
    errors(left).map((d) => d.code),
    ["host-initial"],
  )
  await set(right, { initial: null, scenarios: [{ steps: [] }] })
  await until(
    () =>
      errors(right).some(
        (d) => d.code === "host-contract-config" && d.message.includes(".scenarios"),
      ),
    "offline scenario setting",
  )
  assert.deepEqual(
    errors(right).map((d) => d.code),
    ["host-contract-config"],
  )
  await set(right, undefined)
  await set(left, undefined)
  await clear(right)
  await clear(left)
  return { folders: 2, edited: true, undone: true, cleared: true }
}
