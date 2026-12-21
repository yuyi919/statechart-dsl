import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import {
  evalStatechartSource,
  validateStatechartSource,
  type ValidateSourceReport,
} from "../src/runtime/agent-tools.js"
import type { LiveEvalInput } from "../src/runtime/live-rules.js"

export interface GenerateOptions {
  readonly systemPrompt: string
  readonly model?: string
  readonly baseUrl?: string
  readonly apiKey?: string
  readonly temperature?: number
  readonly maxTokens?: number
}

export interface BehavioralAssertion {
  readonly description: string
  readonly input: LiveEvalInput
  readonly ruleset: string
  readonly expectedValue: unknown
}

export interface StatechartEvalCase {
  readonly id: string
  readonly category: "syntactic" | "semantic" | "intent" | "edge-cases" | "behavioral"
  readonly title: string
  readonly prompt: string
  readonly requiredKeywords: readonly string[]
  readonly referenceCode: string
  readonly behavioralChecks?: readonly BehavioralAssertion[]
}

export interface StatechartEvalOutcome {
  readonly id: string
  readonly category: StatechartEvalCase["category"]
  readonly title: string
  readonly passed: boolean
  readonly score: number
  readonly syntaxValid: boolean
  readonly keywordScore: number
  readonly behavioralScore: number
  readonly similarity: number
  readonly validation: ValidateSourceReport
  readonly behavioralFailures: readonly string[]
}

export function loadSystemPrompt(): string {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const promptPath = path.resolve(here, "../prompts/statechart-system-prompt.md")
  return fs.readFileSync(promptPath, "utf-8")
}

export function extractCodeBlock(response: string): string {
  const match = response.match(/```(?:sc|statechart|dsl)?\s*\n([\s\S]*?)```/i)
  if (match && match[1] !== undefined) {
    return match[1].trim()
  }
  return response.trim()
}

export function calculateSimilarity(actual: string, expected: string): number {
  const tokenize = (s: string): Set<string> =>
    new Set(
      s
        .toLowerCase()
        .replace(/\/\/[^\n]*/g, " ")
        .split(/[^a-z0-9_]+/)
        .filter((t) => t.length > 0),
    )
  const a = tokenize(actual)
  const b = tokenize(expected)
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0
  let intersection = 0
  for (const token of a) {
    if (b.has(token)) intersection++
  }
  const union = a.size + b.size - intersection
  return union === 0 ? 0 : Math.round((intersection / union) * 1000) / 1000
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export async function scoreStatechartCandidate(
  evalCase: StatechartEvalCase,
  candidateSource: string,
): Promise<StatechartEvalOutcome> {
  const code = extractCodeBlock(candidateSource)
  const validation = await validateStatechartSource(code)
  const syntaxValid = validation.ok && validation.errorCount === 0

  const lower = code.toLowerCase()
  let keywordHits = 0
  for (const kw of evalCase.requiredKeywords) {
    if (lower.includes(kw.toLowerCase())) {
      keywordHits++
    }
  }
  const keywordScore =
    evalCase.requiredKeywords.length > 0 ? keywordHits / evalCase.requiredKeywords.length : 1

  const behavioralFailures: string[] = []
  let behavioralPassed = 0
  const checks = evalCase.behavioralChecks ?? []
  if (syntaxValid && checks.length > 0) {
    for (const check of checks) {
      const ev = await evalStatechartSource(code, check.input, { ruleset: check.ruleset })
      if (!ev.ok) {
        behavioralFailures.push(`${check.description}: eval error (${ev.error ?? "unknown"})`)
        continue
      }
      const actualVal = ev.results[check.ruleset]?.value
      if (deepEqualJson(actualVal, check.expectedValue)) {
        behavioralPassed++
      } else {
        behavioralFailures.push(
          `${check.description}: expected ${JSON.stringify(check.expectedValue)}, got ${JSON.stringify(actualVal)}`,
        )
      }
    }
  } else if (!syntaxValid && checks.length > 0) {
    behavioralFailures.push("Skipped behavioral assertions because validation failed.")
  }

  const behavioralScore = checks.length > 0 ? behavioralPassed / checks.length : 1
  const similarity = calculateSimilarity(code, evalCase.referenceCode)
  const score = syntaxValid
    ? Math.round((keywordScore * 0.4 + behavioralScore * 0.6) * 1000) / 1000
    : 0
  const passed = syntaxValid && keywordScore === 1 && behavioralScore === 1

  return Object.freeze({
    id: evalCase.id,
    category: evalCase.category,
    title: evalCase.title,
    passed,
    score,
    syntaxValid,
    keywordScore,
    behavioralScore,
    similarity,
    validation,
    behavioralFailures: Object.freeze(behavioralFailures),
  })
}

export async function generateResponse(
  prompt: string,
  options: GenerateOptions,
): Promise<string> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is not set. Run with --mode=reference for offline baseline checks, or set OPENAI_API_KEY for live LLM evaluation.",
    )
  }
  const baseUrl = (options.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(
    /\/+$/,
    "",
  )
  const model = options.model ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini"

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: options.temperature ?? 0,
      max_tokens: options.maxTokens ?? 2048,
      messages: [
        { role: "system", content: options.systemPrompt },
        { role: "user", content: prompt },
      ],
    }),
  })

  if (!response.ok) {
    const errText = await response.text()
    throw new Error(`LLM request failed (${response.status}): ${errText.slice(0, 300)}`)
  }

  const data = (await response.json()) as {
    choices?: readonly { message?: { content?: string | null } }[]
  }
  const content = data.choices?.[0]?.message?.content
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("LLM returned an empty response.")
  }
  return content
}
