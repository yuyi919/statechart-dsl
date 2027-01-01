import { execFileSync } from "node:child_process"
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { expect, test } from "vite-plus/test"
import { parse } from "yaml"

const ROOT = resolve(import.meta.dirname, "..")
const laiGuide = "langium-dsl-engineering/references/lai-statechart.md"
const boundaries = ".agents/skills/module-boundaries"
const DOC_FILES = [
  "AGENTS.md",
  "README.md",
  "CONTRIBUTING.md",
  ".changeset/README.md",
  "packages/statechart-compiler/README.md",
  "apps/vscode/README.md",
  "examples/README.md",
  "examples/packages/werewolf/README.md",
  "examples/packages/werewolf-configurable/README.md",
  ...globSync("docs/**/*.md", { cwd: ROOT }),
  ".agents/skills/backlog-workflow/SKILL.md",
  ".agents/skills/README.md",
  ".agents/module-boundaries/profile.md",
  ...globSync(`${boundaries}/**/*.md`, { cwd: ROOT }).map((file) => file.replaceAll("\\", "/")),
  ".agents/skills/write-statechart/SKILL.md",
  ".agents/skills/dsl-syntax-evolution/SKILL.md",
  ".agents/skills/langium-dsl-engineering/SKILL.md",
  `.agents/skills/${laiGuide}`,
]

test("multi-harness entry files forward cleanly to AGENTS.md", () => {
  for (const name of ["CLAUDE.md", "GEMINI.md"]) {
    const file = resolve(ROOT, name)
    expect(existsSync(file), `${name} should exist`).toBe(true)
    expect(readFileSync(file, "utf8").trim(), `${name} must stay a thin @AGENTS.md pointer`).toBe(
      "@AGENTS.md",
    )
  }
})

test("repository docs contain no broken relative Markdown links", () => {
  const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g
  for (const rel of DOC_FILES) {
    const abs = resolve(ROOT, rel)
    const text = readFileSync(abs, "utf8")
    for (const match of text.matchAll(linkRe)) {
      const target = match[1]?.split("#")[0]?.trim()
      if (!target || /^(https?:|mailto:)/.test(target)) continue
      const resolved = resolve(dirname(abs), target)
      if (rel.startsWith(boundaries + "/")) {
        expect(
          relative(resolve(ROOT, boundaries), resolved),
          `${rel} must remain portable`,
        ).not.toMatch(/^\.\.(?:[\\/]|$)/)
      }
      expect(existsSync(resolved), `${rel} has broken link -> ${match[1]}`).toBe(true)
    }
  }
})

test("module-boundaries keeps portable guidance and repository policy separate", () => {
  const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8")
  expect(read("AGENTS.md")).toContain(`](${boundaries}/SKILL.md)`)
  expect(read(".agents/skills/README.md")).toContain("](module-boundaries/SKILL.md)")
  expect(read("AGENTS.md")).toContain("](.agents/module-boundaries/profile.md)")
  expect(read(".agents/skills/README.md")).toContain("](../module-boundaries/profile.md)")
  expect(existsSync(resolve(ROOT, boundaries, "local"))).toBe(false)
  const skill = read(`${boundaries}/SKILL.md`)
  const frontmatter = skill.match(/^---\r?\n([\s\S]*?)^---\r?$/m)?.[1]
  expect(parse(frontmatter ?? "")).toMatchObject({
    name: "module-boundaries",
    description: expect.stringMatching(/\S/),
    license: "MIT",
  })
  expect(skill).toContain("](references/calibration-guide.md)")
  expect(skill).toContain("](references/archetypes.md)")
  const lock = JSON.parse(read("skills-lock.json")).skills["module-boundaries"]
  expect(lock).toMatchObject({
    source: "yuyi919/workflow-skills",
    skillPath: "skills/module-boundaries/SKILL.md",
    installMode: "copy",
    commit: expect.stringMatching(/^[0-9a-f]{40}$/),
  })
  expect(lock.ref).toBe(lock.commit)
})

test("refreshing LAI skills preserves the four local guide links and descriptor spelling", () => {
  const skills = resolve(ROOT, ".agents/skills")
  const index = readFileSync(resolve(skills, "README.md"), "utf8")
  expect(index).toContain(`](${laiGuide})`)
  for (const name of ["lai", "lai-gen-descriptor", "lai-gen-evals"]) {
    const text = readFileSync(resolve(skills, name, "SKILL.md"), "utf8")
    expect(text, name).toContain(`](../${laiGuide})`)
    if (name !== "lai-gen-evals") {
      expect(text, name).toContain("langiumConfig")
      expect(text, name).not.toContain("langium_config")
    }
  }
})

test("pnpm run commands documented in AGENTS.md exist in root package.json", () => {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
    scripts?: Record<string, string>
  }
  const scripts = new Set(Object.keys(pkg.scripts ?? {}))
  const text = readFileSync(resolve(ROOT, "AGENTS.md"), "utf8")
  for (const match of text.matchAll(/pnpm run ([a-zA-Z0-9:_-]+)/g)) {
    const name = match[1]
    if (!name) throw new Error("Expected a script name")
    expect(scripts.has(name), `AGENTS.md references unknown script: pnpm run ${match[1]}`).toBe(
      true,
    )
  }
})

test("AGENTS.md stays lean and free of dynamic task/status clutter", () => {
  const text = readFileSync(resolve(ROOT, "AGENTS.md"), "utf8")
  const lines = text.split(/\r?\n/)
  expect(
    lines.length,
    "Keep AGENTS.md lean (<= 100 lines); move details to docs/ or skills",
  ).toBeLessThanOrEqual(100)
  const sections = text.split(/^<!--VITE PLUS (?:START|END)-->\r?$/m)
  expect(sections).toHaveLength(3)
  expect(text.match(/^<!--VITE PLUS (?:START|END)-->\r?$/gm)?.map((line) => line.trim())).toEqual([
    "<!--VITE PLUS START-->",
    "<!--VITE PLUS END-->",
  ])
  const [intro = "", managed = "", footer = ""] = sections
  expect(managed).toContain("# Using Vite+, the Unified Toolchain for the Web")
  expect(managed).toContain("## Review Checklist")
  expect(
    intro + "\n" + footer,
    "Keep dynamic task checklists out of the project-owned AGENTS.md content",
  ).not.toMatch(/^\s*[-+*] \[[ xX]\] /m)
})

test("Backlog CLI guidance stays pinned and initialized without external side effects", () => {
  const text = readFileSync(resolve(ROOT, "AGENTS.md"), "utf8")
  expect(text.match(/^<!-- BACKLOG.MD GUIDELINES (?:START|END) -->$/gm)).toEqual([
    "<!-- BACKLOG.MD GUIDELINES START -->",
    "<!-- BACKLOG.MD GUIDELINES END -->",
  ])
  const version = text.match(/<!-- backlog.md-instructions-version: ([^ ]+) -->/)?.[1]
  expect(version).toMatch(/^\d+\.\d+\.\d+$/)
  expect(text).toContain(`pnpm --silent dlx backlog.md@${version}`)
  const config = readFileSync(resolve(ROOT, "backlog/config.yml"), "utf8")
  for (const name of [
    "remote_operations",
    "auto_commit",
    "auto_open_browser",
    "bypass_git_hooks",
  ]) {
    expect(config).toMatch(new RegExp(`^${name}: false$`, "m"))
  }
  expect(config).toMatch(/^browser_hostname: "127\.0\.0\.1"$/m)
})

test("README order example runs against the generated XState machine", () => {
  const readme = readFileSync(resolve(ROOT, "README.md"), "utf8")
  const model = readme.match(/^```sc\r?\n([\s\S]*?)^```/m)?.[1]
  const caller = readme.match(/^```ts\r?\n([\s\S]*?)^```/m)?.[1]
  if (!model || !caller) throw new Error("Expected StateClause and TypeScript examples")
  const compiler = resolve(ROOT, "packages/statechart-compiler")
  const cwd = mkdtempSync(resolve(compiler, "tests/.readme-"))
  try {
    writeFileSync(resolve(cwd, "order.sc"), model)
    execFileSync(
      process.execPath,
      [resolve(compiler, "dist/cli/main.mjs"), "generate", "order.sc", "-d", "."],
      { cwd },
    )
    for (const [source, expected] of [
      [caller, "Review"],
      [caller.replace("amount: 150", "amount: 100"), "Approved"],
    ] as const) {
      writeFileSync(resolve(cwd, "run.ts"), source)
      expect(execFileSync(process.execPath, ["run.ts"], { cwd, encoding: "utf8" }).trim()).toBe(
        expected,
      )
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20000)

test("the Live cleanup example checks cancellation and evaluation failure", () => {
  const guide = readFileSync(resolve(ROOT, "docs/LIVE-MACHINE.md"), "utf8")
  const example = guide.match(/^```js\r?\n([\s\S]*?)^```/m)?.[1]
  if (!example) throw new Error("Expected a standalone Live cleanup example")
  const output = execFileSync(process.execPath, ["--input-type=module"], {
    cwd: resolve(ROOT, "packages/statechart-compiler"),
    input: example,
    encoding: "utf8",
    timeout: 15000,
  })
  expect(output.trim().split(/\r?\n/)).toEqual(["Cancelled done", "Loading error"])
}, 20000)
