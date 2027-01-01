#!/usr/bin/env node
import { Command, Option } from "commander"
import chalk from "chalk"
import * as fs from "node:fs"
import * as path from "node:path"
import { checkedDocuments, loadDocuments, readJsonInput } from "./cli-util.js"
import { installSkill } from "./install-skill.js"
import { compileModuleIR } from "../ir/lower.js"
import { checkPackage, writePackage } from "./write-package.js"
import type { Drift } from "./generated-files.js"
import {
  assertGenerateCompatible,
  checkGeneratedModels,
  generateFromModel,
  type GenerateTarget,
} from "./generator.js"
import { evaluateLoadedRules, outlineModel, validationReport } from "../runtime/agent-tools.js"
import { summarizeCoverage } from "../runtime/grammar-coverage.js"
import { normalizeDiagnostics } from "../runtime/diagnostics.js"
import { loadLiveDocument } from "../runtime/live-rules.js"
import { version } from "../version.js"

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

function reportDrift(destination: string, changes: Drift[]) {
  if (!changes.length) {
    console.log(chalk.green("Outputs are up to date: " + destination))
    return
  }
  for (const change of changes) console.error(chalk.red(change.kind + ": " + change.path))
  process.exitCode = 2
}

const program = new Command()

program
  .name("statechart-cli")
  .description("Compile StateClause (.sc) files or directories to XState v6 TypeScript")
  .version(version)

program
  .command("install-skill")
  .description(
    "Install the bundled StateClause skill in .agents/skills/stateclause for this project",
  )
  .allowExcessArguments(false)
  .action(() => {
    try {
      console.log(installSkill())
      console.log(
        "\nAgent prompt\n" +
          "Before writing, reviewing or debugging StateClause (.sc) models or rulesets, read .agents/skills/stateclause/SKILL.md. " +
          "After edits, check the changed file or module directory with the local CLI, e.g. `pnpm exec stateclause check light.sc`.",
      )
    } catch (error) {
      program.error(error instanceof Error ? error.message : String(error))
    }
  })

program
  .command("emit-pkg")
  .argument("<directory>", "Module directory containing .sc files")
  .requiredOption("-d, --destination <dir>", "Generated package directory")
  .option("--name <name>", "Package name", "@stateclause/generated")
  .option("--effect", "Add ./effect and ./rules entries using the module service bindings")
  .option(
    "--check",
    "Compare package sources, config and stamp without writing or building (exit 2 on drift)",
  )
  .description("Emit a standalone XState v6 module package")
  .action(
    async (
      directory: string,
      opts: { destination: string; name: string; effect?: boolean; check?: boolean },
    ) => {
      try {
        const files = resolveInputFiles(directory)
        if (!fs.statSync(directory).isDirectory()) throw new Error("Expected a module directory")
        if (!files.length) throw new Error("No .sc files found in " + directory)
        const [document] = await checkedDocuments(files)
        const ir = compileModuleIR(document!.parseResult.value)
        const effectDirectory = opts.effect ? directory : undefined
        if (opts.check)
          return reportDrift(
            opts.destination,
            checkPackage(ir, opts.destination, opts.name, effectDirectory),
          )
        writePackage(ir, opts.destination, opts.name, effectDirectory)
        console.log(chalk.green("Generated package: " + opts.destination))
      } catch (error) {
        program.error(error instanceof Error ? error.message : String(error))
      }
    },
  )

program
  .command("generate")
  .argument("<target>", "Source .sc file or directory containing .sc files")
  .option("-d, --destination <dir>", "Output directory", "generated")
  .addOption(new Option("--target <version>", "XState version").choices(["v6"]).default("v6"))
  .option("--impl", "Also generate an editable .impl.ts skeleton if it does not exist", false)
  .option("--mermaid", "Also export a Mermaid stateDiagram-v2 (.mmd) file", false)
  .option(
    "--check",
    "Compare without writing (exit 2 on drift). Directory input also checks for orphan machine files",
  )
  .description("Compile .sc statechart file(s) into XState v6 TypeScript")
  .action(
    async (
      target: string,
      opts: {
        destination: string
        impl: boolean
        mermaid: boolean
        target: GenerateTarget
        check?: boolean
      },
    ) => {
      try {
        const inputs = resolveInputFiles(target)
        if (inputs.length === 0 && !opts.check) {
          console.warn(chalk.yellow(`No .sc files found in ${target}`))
          return
        }
        const documents = await checkedDocuments(inputs, (selected) =>
          assertGenerateCompatible(
            selected.flatMap((doc) => doc.parseResult.value.machines),
            opts.target,
          ),
        )
        const options = {
          destination: opts.destination,
          target: opts.target,
          emitImplStub: opts.impl,
          emitMermaid: opts.mermaid,
        }
        const models = documents.map((doc) => doc.parseResult.value)
        if (opts.check)
          return reportDrift(
            opts.destination,
            checkGeneratedModels(models, options, fs.statSync(target).isDirectory()),
          )
        for (const model of models) {
          const files = generateFromModel(model, options)
          for (const f of files) {
            console.log(chalk.green(`Generated: ${f}`))
          }
        }
      } catch (error) {
        program.error(error instanceof Error ? error.message : String(error))
      }
    },
  )

program
  .command("check")
  .argument("<target>", "Source .sc file or directory containing .sc files")
  .description("Parse and statically validate .sc file(s) without emitting code")
  .action(async (target: string) => {
    const inputs = resolveInputFiles(target)
    for (const doc of await checkedDocuments(inputs)) {
      const file = doc.uri.fsPath
      const model = doc.parseResult.value
      console.log(
        chalk.green(`OK: ${file} (${model.machines.length} machine(s) validated with 0 errors)`),
      )
    }
  })

program
  .command("validate")
  .argument("<target>", "Source .sc file or directory containing .sc files")
  .option("--json", "Emit machine-readable JSON diagnostics", false)
  .description("Validate .sc file(s) with structured diagnostics for CI and AI agents")
  .action(async (target: string, opts: { json: boolean }) => {
    const inputs = resolveInputFiles(target, opts.json)
    const results = []
    let hasErrors = false
    for (const doc of await loadDocuments(inputs)) {
      const file = doc.uri.fsPath
      const report = validationReport(doc.parseResult.value, normalizeDiagnostics(doc))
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
  .option("--json", "Include event payloads and binding contracts in the JSON outline", false)
  .description("Inspect .sc structure and data-only projections without executing effects")
  .action(async (target: string, opts: { json: boolean }) => {
    const inputs = resolveInputFiles(target, opts.json)
    const results = []
    let hasErrors = false
    for (const doc of await loadDocuments(inputs)) {
      const file = doc.uri.fsPath
      const diagnostics = normalizeDiagnostics(doc)
      const report = outlineModel(doc.parseResult.value, diagnostics)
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
            `  machine ${m.name}: facts=[${m.facts.join(", ")}] rulesets=[${m.rulesets.map((rs) => `${rs.name}:${rs.strategy}`).join(", ")}] states=[${m.states.map((s) => `${s.name} (${s.kind})`).join(", ")}]`,
          )
          const { layer, dataOnly, effectsExecuted, diagnostics } = m.structure
          console.log(`    layer=${layer} dataOnly=${dataOnly} effectsExecuted=${effectsExecuted}`)
          for (const d of diagnostics)
            console.log(`    ${d.line}:${d.column} ${d.code} ${d.message}`)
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
    "JSON input { context, event?, arg? } for one rule, args? keyed by rule name for a batch, or @path/to/input.json",
  )
  .option(
    "-r, --ruleset <name>",
    "Require a matching input for one rule (default: report all and skip unmatched domains)",
  )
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
    const parsedInput = readJsonInput(opts.input, opts.ruleset)
    if (!parsedInput.ok) {
      if (opts.json) {
        console.log(JSON.stringify({ file: abs, ok: false, error: parsedInput.error }, null, 2))
      } else {
        console.error(chalk.red(parsedInput.error))
      }
      process.exit(1)
    }
    const [doc] = await loadDocuments([abs])
    const report = evaluateLoadedRules(
      loadLiveDocument(doc!),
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
      for (const [name, skip] of Object.entries(report.skipped)) {
        console.log(`  ${name} skipped (${skip.reason}, expected ${skip.expected.join(" | ")})`)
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
    const docs = await loadDocuments(files)
    const report = summarizeCoverage(docs.map((doc) => ({ name: doc.uri.fsPath, doc })))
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
