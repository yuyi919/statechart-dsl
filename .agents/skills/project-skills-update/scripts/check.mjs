// Match the JSON stdout of "npx skills check -p --json" against one project lock.
import { readFileSync } from "node:fs"
import { json } from "node:stream/consumers"

const [source, ...names] = process.argv.slice(2)

function stop(message) {
  console.error(message)
  process.exit(2)
}

if (!/^[\w.-]+\/[\w.-]+$/.test(source) || !names.length ||
    names.some(name => !/^[\w.-]+$/.test(name)) || new Set(names).size !== names.length || process.stdin.isTTY) {
  stop("用法：将 skills check 的 JSON 输出传给 node check.mjs owner/repo skill-name [skill-name ...]")
}

let rows
try {
  rows = await json(process.stdin)
} catch {
  stop("未读到有效 JSON。请核对 CLI 版本、退出码和标准错误。")
}

if (!Array.isArray(rows) || rows.length !== names.length) {
  stop("返回的技能数与请求不符。空结果不能证明已是最新，请核对来源、项目锁和名称。")
}

let lock
try {
  lock = JSON.parse(readFileSync("skills-lock.json", "utf8"))
} catch {
  stop("请在目标项目根目录运行，并确认 skills-lock.json 可读。")
}
if (lock?.version !== 2 || !lock.skills || Array.isArray(lock.skills) || typeof lock.skills !== "object") {
  stop("无法识别的项目锁文件，需要版本 2。")
}

const validStatuses = new Set(["up_to_date", "outdated", "missing", "modified"])
const report = names.map(name => {
  const matches = rows.filter(row => row?.name === name)
  const row = matches[0]
  if (matches.length !== 1 || row.scope !== "project" || row.source !== source) {
    stop("目标不唯一，或项目范围、技能名、来源不符。")
  }
  if (!validStatuses.has(row.status) || row.error != null ||
      (row.modified !== undefined && typeof row.modified !== "boolean")) {
    stop("存在跳过、失败或无法确认的记录。请检查原始 CLI 结果。")
  }
  const entry = lock.skills[name]
  if (entry?.sourceType !== "github" || entry.source !== source ||
      typeof row.hash !== "string" || !row.hash.trim() || row.hash !== entry.computedHash) {
    stop("检查结果与当前 GitHub 项目锁不符，请核对来源、锁记录和检查时点。")
  }
  return {
    name, status: row.status, modified: row.modified === true || row.status === "modified",
    explicitRef: entry.ref != null,
  }
})
console.log(JSON.stringify(report))
if (report.some(row => row.status !== "up_to_date" || row.modified || row.explicitRef)) process.exitCode = 1
