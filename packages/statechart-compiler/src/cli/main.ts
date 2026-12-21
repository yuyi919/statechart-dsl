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

function resolveInputFiles(target: string): string[] {
  const abs = path.resolve(target)
  if (!fs.existsSync(abs)) {
    console.error(chalk.red(`Path does not exist: ${target}`))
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
    async (
      target: string,
      opts: { destination: string; impl: boolean; mermaid: boolean },
    ) => {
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

program.parse(process.argv)
