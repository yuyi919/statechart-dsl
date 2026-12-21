#!/usr/bin/env node
import { Command } from "commander"
import chalk from "chalk"
import * as fs from "node:fs"
import * as path from "node:path"
import { NodeFileSystem } from "langium/node"
import type { Model } from "../language/generated/ast.js"
import { createStatechartServices } from "../language/statechart-module.js"
import { extractAstNode } from "./cli-util.js"
import { generateFromModel } from "./generator.js"
import {
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../runtime/agent-tools.js"
import { analyzeStatechartGrammarCoverage } from "../runtime/grammar-coverage.js"
import type { LiveEvalInput } from "../runtime/live-rules.js"

function resolveInputFiles(target: string, jsonMode = false): string[] {
  const abs = path.resolve(target)
  if (!fs.existsSync(abs)) {
    const error = `Path does not exist: ${target}`
    if (jsonMode) {
      console.log(JSON.stringify({ ok: false, error, files: [] }, null, 2))
    } else {
      console.error(chalk.red(error))
    }
    process.exit(1)
  }
  const stat = fs.statSync(abs)
  if (stat.isFile()) return [abs]
  const files: string[] = []
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".sc")) {
      files.push(path.join(abs, entry.name))
    }
  }
  return files.sort()
}

const program = new Command()

program
  .name("statechart-cli")
  .description("Compile Statechart DSL (.sc) files or directories to XState v5 TypeScript")
  .version("0.3.0")

program
  .command("generate")
  .argument("<target>", "Source .sc file or directory containing .sc files")
  .option("-d, --destination <dir>", "Output directory", "generated")
  .option("--impl", "Also generate an editable .impl.ts skeleton if it does not exist", false)
  .option("--mermaid", "Also export a Mermaid stateDiagram-v2 (.mmd) file", false)
  .description("Compile .sc statechart file(s) into XState v5 TypeScript")
  .action(
    async (target: string, opts: { destination: string; impl: boolean; mermaid: boolean }) => {
      const services = createStatechartServices(NodeFileSystem).Statechart
      const inputs = resolveInputFiles(target)
      if (inputs.length === 0) {
        console.warn(chalk.yellow(`No .sc files found in ${target}`))
        return
      }
      for (const file of inputs) {
        const { model } = await extractAstNode<Model>(file, services)
        const files = generateFromModel(model, {
          destination: opts.destination,
          emitImplStub: opts.impl,
          emitMermaid: opts.mermaid,
        })
        for (const f of files) {
          console.log(chalk.green(`Generated: ${f}`))
        }
      }
    },
  )

program
  .command("check")
  .argument("<target>", "Source .sc file or directory containing .sc files")
  .description("Parse and statically validate .sc file(s) without emitting code")
  .action(async (target: string) => {
    const services = createStatechartServices(NodeFileSystem).Statechart
    const inputs = resolveInputFiles(target)
    for (const file of inputs) {
      const { model } = await extractAstNode<Model>(file, services)
      console.log(
        chalk.green(`OK: ${file} (${model.machines.length} machine(s) validated with 0 errors)`),
      )
    }
  })

function readJsonInput(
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

program
  .command("validate")
  .argument("<target>", "Source .sc file or directory containing .sc files")
  .option("--json", "Emit machine-readable JSON diagnostics", false)
  .description("Validate .sc file(s) with structured diagnostics for CI and AI agents")
  .action(async (target: string, opts: { json: boolean }) => {
    const inputs = resolveInputFiles(target, opts.json)
    const results = []
    let hasErrors = false
    for (const file of inputs) {
      const source = fs.readFileSync(file, "utf-8")
      const report = await validateStatechartSource(source)
      if (!report.ok) hasErrors = true
      results.push({ file, ...report })
    }
    if (opts.json) {
      console.log(JSON.stringify({ ok: !hasErrors, files: results }, null, 2))
    } else {
      for (const r of results) {
        if (r.ok) {
          console.log(chalk.green(`OK: ${r.file} (${r.warningCount} warning(s))`))
        } else {
          console.error(chalk.red(`FAIL: ${r.file} (${r.errorCount} error(s))`))
          for (const d of r.diagnostics) {
            const line = `  [${d.severity}] L${d.line}:${d.column} ${d.message}`
            console.error(d.severity === "error" ? chalk.red(line) : chalk.yellow(line))
          }
        }
      }
    }
    if (hasErrors) process.exit(1)
  })

program
  .command("outline")
  .argument("<target>", "Source .sc file or directory containing .sc files")
  .option("--json", "Emit machine-readable JSON outline", false)
  .description("Inspect types, facts, rulesets, and states of .sc file(s)")
  .action(async (target: string, opts: { json: boolean }) => {
    const inputs = resolveInputFiles(target, opts.json)
    const results = []
    let hasErrors = false
    for (const file of inputs) {
      const source = fs.readFileSync(file, "utf-8")
      const report = await outlineStatechartSource(source)
      if (!report.ok) hasErrors = true
      results.push({ file, ...report })
    }
    if (opts.json) {
      console.log(JSON.stringify({ ok: !hasErrors, files: results }, null, 2))
    } else {
      for (const r of results) {
        console.log(chalk.cyan(`${r.file} (${r.machines.length} machine(s))`))
        for (const m of r.machines) {
          console.log(
            `  machine ${m.name}: facts=[${m.facts.join(", ")}] rulesets=[${m.rulesets.map((rs) => `${rs.name}:${rs.strategy}`).join(", ")}] states=[${m.states.map((s) => s.name).join(", ")}]`,
          )
        }
      }
    }
    if (hasErrors) process.exit(1)
  })

program
  .command("eval")
  .argument("<file>", "Source .sc file to evaluate")
  .requiredOption(
    "-i, --input <json-or-@file>",
    "JSON input { context, event } or @path/to/input.json",
  )
  .option("-r, --ruleset <name>", "Evaluate only the specified ruleset (defaults to all)")
  .option("--json", "Emit machine-readable JSON evaluation trace", false)
  .description("Evaluate .sc ruleset(s) deterministically using the zero-eval runtime")
  .action(async (file: string, opts: { input: string; ruleset?: string; json: boolean }) => {
    const abs = path.resolve(file)
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      const error = !fs.existsSync(abs)
        ? `File does not exist: ${file}`
        : `Expected a .sc file path, but got a directory: ${file}`
      if (opts.json) {
        console.log(JSON.stringify({ file: abs, ok: false, error }, null, 2))
      } else {
        console.error(chalk.red(error))
      }
      process.exit(1)
    }
    const parsedInput = readJsonInput(opts.input)
    if (!parsedInput.ok) {
      if (opts.json) {
        console.log(JSON.stringify({ file: abs, ok: false, error: parsedInput.error }, null, 2))
      } else {
        console.error(chalk.red(parsedInput.error))
      }
      process.exit(1)
    }
    const source = fs.readFileSync(abs, "utf-8")
    const report = await evalStatechartSource(
      source,
      parsedInput.input,
      opts.ruleset !== undefined ? { ruleset: opts.ruleset } : undefined,
    )
    if (opts.json) {
      console.log(JSON.stringify({ file: abs, ...report }, null, 2))
    } else if (report.ok) {
      console.log(chalk.green(`Evaluated ${report.machineName ?? abs}:`))
      for (const [name, ev] of Object.entries(report.results)) {
        console.log(
          `  ${name} (${ev.strategy}) => ${JSON.stringify(ev.value)} [${ev.matchedArms.length} hit(s)]`,
        )
      }
    } else {
      console.error(chalk.red(`Eval failed: ${report.error ?? "unknown error"}`))
    }
    if (!report.ok) process.exit(1)
  })

program
  .command("coverage")
  .argument("<targets...>", "One or more .sc files or directories to analyze")
  .option("--json", "Emit machine-readable JSON grammar coverage report", false)
  .description("Analyze grammar construct coverage across .sc example files")
  .action(async (targets: string[], opts: { json: boolean }) => {
    const seen = new Set<string>()
    const files: string[] = []
    for (const target of targets) {
      for (const file of resolveInputFiles(target, opts.json)) {
        if (!seen.has(file)) {
          seen.add(file)
          files.push(file)
        }
      }
    }
    const sources = files.map((file) => ({
      name: file,
      source: fs.readFileSync(file, "utf-8"),
    }))
    const report = await analyzeStatechartGrammarCoverage(sources)
    const hasFileErrors = report.perFile.some((f) => !f.ok)
    if (opts.json) {
      console.log(JSON.stringify({ ok: !hasFileErrors, ...report }, null, 2))
    } else {
      console.log(
        chalk.cyan(
          `Grammar coverage: ${report.coveredCount}/${report.totalConstructs} (${report.coveragePercent}%) across ${files.length} file(s)`,
        ),
      )
      if (report.missing.length > 0) {
        console.log(chalk.yellow(`Missing constructs: ${report.missing.join(", ")}`))
      }
    }
    if (hasFileErrors) process.exit(1)
  })

program.parse(process.argv)
