import type { AstNode, LangiumCoreServices, LangiumDocument } from "langium"
import chalk from "chalk"
import * as path from "node:path"
import * as fs from "node:fs"
import { URI } from "langium"
import { Diagnostic } from "vscode-languageserver"
import type { LiveEvalInput } from "../runtime/live-rules.js"

export async function extractDocument(
  fileName: string,
  services: LangiumCoreServices,
): Promise<LangiumDocument> {
  const extensions = services.LanguageMetaData.fileExtensions
  if (!extensions.includes(path.extname(fileName))) {
    console.error(
      chalk.yellow(`Please choose a file with one of these extensions: ${extensions.join(", ")}.`),
    )
    process.exit(1)
  }

  if (!fs.existsSync(fileName)) {
    console.error(chalk.red(`File ${fileName} does not exist.`))
    process.exit(1)
  }

  const document = await services.shared.workspace.LangiumDocuments.getOrCreateDocument(
    URI.file(path.resolve(fileName)),
  )
  await services.shared.workspace.DocumentBuilder.build([document], { validation: true })
  return document
}

export async function extractAstNode<T extends AstNode>(
  fileName: string,
  services: LangiumCoreServices,
): Promise<{ model: T; document: LangiumDocument }> {
  const document = await extractDocument(fileName, services)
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
    console.error(chalk.red("Validation errors found:"))
    for (const err of errors) {
      console.error(
        chalk.red(
          `  error line ${err.range.start.line + 1}:${err.range.start.character + 1} - ${Diagnostic.getMessageString(err)}`,
        ),
      )
    }
    process.exit(1)
  }

  return { model: document.parseResult.value as T, document }
}

export function readJsonInput(
  raw: string,
): { ok: true; input: LiveEvalInput } | { ok: false; error: string } {
  try {
    const text = raw.startsWith("@") ? fs.readFileSync(path.resolve(raw.slice(1)), "utf-8") : raw
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        error: "Input JSON must be a plain object with optional 'context' and 'event' objects.",
      }
    }
    const rec = parsed as Record<string, unknown>
    const unknownKeys = Object.keys(rec).filter((key) => key !== "context" && key !== "event")
    if (unknownKeys.length > 0) {
      return {
        ok: false,
        error: `Unknown top-level input keys: ${unknownKeys.map((key) => JSON.stringify(key)).join(", ")}. Only "context" and "event" are allowed.${unknownKeys.includes("ctx") ? ' Use "context" instead of "ctx".' : ""}`,
      }
    }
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
    return { ok: true, input: { context, event } }
  } catch (err) {
    return {
      ok: false,
      error: `Failed to read/parse --input JSON: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}
