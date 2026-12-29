import { NodeFileSystem } from "langium/node"
import { createStatechartServices } from "../language/statechart-module.js"
import type { Model } from "../language/generated/ast.js"
import type { LangiumDocument } from "langium"
import chalk from "chalk"
import * as path from "node:path"
import * as fs from "node:fs"
import { URI } from "langium"
import { Diagnostic } from "vscode-languageserver"
import type { LiveEvalInput } from "../runtime/live-rules.js"
import { ruleArgumentError } from "../runtime/eval-input.js"

// Build complete directories once, retaining the caller's file selection and order.
export async function loadDocuments(files: readonly string[]): Promise<LangiumDocument<Model>[]> {
  const { LangiumDocuments, DocumentBuilder } =
    createStatechartServices(NodeFileSystem).shared.workspace
  const paths = new Set(files.map((file) => path.resolve(file)))
  for (const dir of new Set([...paths].map((file) => path.dirname(file)))) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".sc")) paths.add(path.join(dir, entry.name))
    }
  }
  const docs = await Promise.all(
    [...paths].map((file) => LangiumDocuments.getOrCreateDocument(URI.file(file))),
  )
  await DocumentBuilder.build(docs, { validation: true })
  return files.map(
    (file) => LangiumDocuments.getDocument(URI.file(path.resolve(file))) as LangiumDocument<Model>,
  )
}

export async function checkedDocuments(
  files: readonly string[],
  preflight?: (documents: LangiumDocument<Model>[]) => void,
): Promise<LangiumDocument<Model>[]> {
  for (const file of files) {
    if (path.extname(file) !== ".sc") {
      console.error(chalk.yellow("Please choose a file with one of these extensions: .sc."))
      process.exit(1)
    }
  }
  const docs = await loadDocuments(files)
  let failed = false
  for (const document of docs) {
    const diagnostics = document.diagnostics ?? []
    const errors = diagnostics.filter((d) => d.severity === 1)
    const warnings = diagnostics.filter((d) => d.severity === 2)

    for (const w of warnings) {
      console.warn(
        chalk.yellow(
          `warning line ${w.range.start.line + 1}:${w.range.start.character + 1} - ${Diagnostic.getMessageString(w)}`,
        ),
      )
    }

    if (errors.length > 0) {
      console.error(chalk.red("Validation errors found: " + document.uri.fsPath))
      for (const err of errors) {
        console.error(
          chalk.red(
            `  error line ${err.range.start.line + 1}:${err.range.start.character + 1} - ${Diagnostic.getMessageString(err)}`,
          ),
        )
      }
      failed = true
    }
  }
  // Report validation errors first, then include command-specific migration guidance.
  preflight?.(docs)
  if (failed) process.exit(1)
  return docs
}

export function readJsonInput(
  raw: string,
  ruleset?: string,
): { ok: true; input: LiveEvalInput } | { ok: false; error: string } {
  try {
    const text = raw.startsWith("@") ? fs.readFileSync(path.resolve(raw.slice(1)), "utf-8") : raw
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        error:
          "Input JSON must be an object with context, event and optional arg (single) or args (batch).",
      }
    }
    const rec = parsed as Record<string, unknown>
    const unknownKeys = Object.keys(rec).filter(
      (key) => !["context", "event", "arg", "args"].includes(key),
    )
    if (unknownKeys.length > 0) {
      return {
        ok: false,
        error: `Unknown top-level input keys: ${unknownKeys.map((key) => JSON.stringify(key)).join(", ")}. Use "context", "event", "arg" or "args".${unknownKeys.includes("ctx") ? ' Use "context" instead of "ctx".' : ""}`,
      }
    }
    const error = ruleArgumentError(rec, ruleset)
    if (error) return { ok: false, error }
    const context =
      rec.context === undefined
        ? {}
        : typeof rec.context === "object" && rec.context !== null && !Array.isArray(rec.context)
          ? (rec.context as Record<string, unknown>)
          : null
    const event =
      rec.event === undefined
        ? {}
        : typeof rec.event === "object" && rec.event !== null && !Array.isArray(rec.event)
          ? (rec.event as Record<string, unknown>)
          : null
    if (!context || !event) {
      return {
        ok: false,
        error: "'context' and 'event' fields in input JSON must be plain objects.",
      }
    }
    if (
      rec.args !== undefined &&
      (!rec.args || typeof rec.args !== "object" || Array.isArray(rec.args))
    )
      return { ok: false, error: "'args' must be an object keyed by ruleset name." }
    return {
      ok: true,
      input: {
        context,
        ...(rec.event !== undefined && { event }),
        ...(Object.hasOwn(rec, "arg") && { arg: rec.arg }),
        ...(rec.args && { args: rec.args as Record<string, unknown> }),
      },
    }
  } catch (err) {
    return {
      ok: false,
      error: `Failed to read/parse --input JSON: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}
