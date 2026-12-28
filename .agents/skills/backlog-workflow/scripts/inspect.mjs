// Optional, read-only checks for Backlog.md 1.57.4 JSON. No repository or network access.
import { readFileSync } from "node:fs"

function requireInput(ok) {
  if (!ok) throw new Error()
}

const text = value => typeof value === "string" && value.trim().length > 0
const strings = values => Array.isArray(values) && values.every(text)

function issueKey(ref) {
  const normalized = ref.trim().replace(/^ref:\s*/i, "").toLowerCase()
  const url = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/([1-9]\d*)\/?(?:[?#].*)?$/
  const short = /^([\w.-]+\/[\w.-]+)?#([1-9]\d*)$/
  const match = normalized.match(url) ?? normalized.match(short)
  return match && (match[1] ?? "") + "#" + match[2]
}

function findIssue(data, target) {
  const key = issueKey(target)
  requireInput(key && !key.startsWith("#") && data.kind === "task-list" && Array.isArray(data.tasks))
  // A filtered list or --limit may have no pagination metadata. Use the full task list.
  requireInput(data.nextSkip == null && (data.total === undefined || data.total === data.tasks.length))
  const number = key.slice(key.indexOf("#"))
  const matches = []
  const verifyRepo = []
  for (const { id, title, status, assignees, references } of data.tasks) {
    requireInput(text(id) && text(title) && text(status) && strings(assignees) && strings(references))
    const keys = references.map(issueKey)
    const task = { id, title, status, assignees }
    if (keys.includes(key)) matches.push(task)
    else if (keys.includes(number)) verifyRepo.push(task)
  }
  return { matches, verifyRepo }
}

function unchecked(items) {
  requireInput(Array.isArray(items))
  return items.filter(({ index, checked }, i) => {
    requireInput(index === i + 1 && typeof checked === "boolean")
    return !checked
  }).map(item => item.index)
}

function checkTask(data) {
  requireInput(data.kind === "task-view")
  const { id, status, archived, dependencies, subtasks, readiness, acceptanceCriteria, definitionOfDone } = data.task
  const { isBlocked, blockingDependencies, missingDependencies } = readiness
  requireInput(text(id) && text(status) && typeof archived === "boolean" && typeof isBlocked === "boolean")
  requireInput(strings(dependencies) && strings(blockingDependencies) && strings(missingDependencies))
  requireInput(Array.isArray(subtasks) && subtasks.every(task => text(task.id)))
  const openAC = unchecked(acceptanceCriteria)
  const openDoD = unchecked(definitionOfDone)
  const noAC = acceptanceCriteria.length === 0
  if (archived || noAC || openAC.length || openDoD.length ||
      isBlocked || blockingDependencies.length || missingDependencies.length) process.exitCode = 1
  return {
    id, status, archived, noAC, openAC, openDoD, isBlocked, blockingDependencies, missingDependencies,
    dependencies, subtasks: subtasks.map(task => task.id),
  }
}

try {
  const args = process.argv.slice(2)
  requireInput((args[0] === "--issue" && args.length === 2) || (args[0] === "--check" && args.length === 1))
  const data = JSON.parse(readFileSync(0, "utf8"))
  requireInput(data.schemaVersion === 1)
  console.log(JSON.stringify(args[0] === "--check" ? checkTask(data) : findIssue(data, args[1])))
} catch {
  // Parse errors may contain private excerpts from the task.
  console.error("参数或输入无效。--issue owner/repo#123 需要完整的 task list --json，--check 需要 task view ID --json（schemaVersion 1）。")
  process.exitCode = 2
}
