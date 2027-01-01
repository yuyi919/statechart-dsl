import { existsSync, globSync, readFileSync, realpathSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { isBuiltin } from "node:module"
import { expect, test } from "vite-plus/test"
import { readOwnership } from "./architecture/ownership.ts"
import { imports, sourcePattern } from "./architecture/source-imports.ts"

type Manifest = {
  name: string
  version?: string
  private?: boolean
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  exports?: Record<string, string | Readonly<Record<string, string>>>
}

const packages = globSync([
  "{apps,packages}/*/package.json",
  "examples/packages/*/package.json",
]).map((path) => ({
  path,
  root: dirname(path),
  manifest: JSON.parse(readFileSync(path, "utf8")) as Manifest,
}))
const ownership = readOwnership()
const byName = new Map(packages.map((pkg) => [pkg.manifest.name, pkg]))

function packageName(id: string): string {
  return id
    .split("/")
    .slice(0, id.startsWith("@") ? 2 : 1)
    .join("/")
}

function verifyImport(
  pkg: (typeof packages)[number],
  file: string,
  id: string,
  typeOnly = false,
): void {
  const fail = (reason: string) => new Error(`${file}: ${id} (${reason})`)
  if (id.startsWith(".")) {
    const cleanId = id.split("?")[0] ?? id
    const dest = relative(resolve(pkg.root), resolve(dirname(file), cleanId)).replaceAll("\\", "/")
    // Playground reads model text from a data directory outside the package graph.
    if (
      pkg.manifest.name === "@stateclause/web" &&
      dest.startsWith("../../examples/models/") &&
      id === cleanId + "?raw" &&
      cleanId.endsWith(".sc")
    )
      return
    if (dest.startsWith("../") || dest === ".." || dest.startsWith("node_modules/")) {
      throw fail("use a public workspace entry, not a relative import")
    }
    if (pkg.root.replaceAll("\\", "/") === "apps/web" && dest.startsWith("src/")) {
      const from = relative(process.cwd(), file).replaceAll("\\", "/")
      const target = ownership.targetOf(from, cleanId)
      const reason = ownership.violation(from, target, typeOnly)
      if (reason) throw fail(reason)
    }
    return
  }

  if (id === "vscode" && pkg.root.replaceAll("\\", "/") === "apps/vscode") return
  if (isBuiltin(id)) {
    const normRoot = pkg.root.replaceAll("\\", "/")
    if (
      normRoot === "examples/packages/effect-consumer" &&
      file === resolve(pkg.root, "src/checkout.ts") &&
      id === "node:assert/strict"
    )
      return
    if (normRoot !== "apps/server" && normRoot !== "packages/statechart-compiler") {
      throw fail("Node builtins belong to the Node app")
    }
    return
  }
  const name = packageName(id)
  const spec = pkg.manifest.dependencies?.[name] ?? pkg.manifest.peerDependencies?.[name]
  if (!spec) throw fail("undeclared direct dependency")
  const workspace = byName.get(name)
  if (!workspace) return
  if (pkg.manifest.name === "@stateclause/shared") {
    throw fail("shared cannot import a workspace domain, even for types")
  }
  const target = workspace.root.replaceAll("\\", "/")
  if (target.startsWith("apps/")) throw fail("apps cannot be imported by other workspaces")
  const entry = "." + id.slice(name.length)
  // emit-pkg writes a publishable SemVer peer. Only this mapping has a scoped pnpm override.
  const linkedService =
    pkg.manifest.name === "@stateclause/effect-example" &&
    file === resolve(pkg.root, "src/effect.ts") &&
    id === "@stateclause/effect-services" &&
    spec === workspace.manifest.version &&
    spec === pkg.manifest.peerDependencies?.[name] &&
    realpathSync(resolve(pkg.root, "node_modules", name)) === realpathSync(workspace.root)
  if ((spec !== "workspace:*" && !linkedService) || !workspace.manifest.exports?.[entry]) {
    throw fail("use workspace:* and a declared public export")
  }
}

test("each workspace owns its TypeScript and Vite build config", () => {
  expect(packages.length).toBeGreaterThanOrEqual(4)
  expect(byName.size).toBe(packages.length)
  for (const { root } of packages) {
    expect(existsSync(resolve(root, "tsconfig.json")), root).toBe(true)
    const config =
      root.replaceAll("\\", "/") === "apps/vscode" ? "vite.config.mts" : "vite.config.ts"
    expect(existsSync(resolve(root, config)), root).toBe(true)
  }
})

test("distributed packages identify the trusted GitHub repository and their own directory", () => {
  const repo = "https://github.com/yuyi919/stateclause"
  for (const name of ["@stateclause/compiler", "stateclause"]) {
    const { manifest, root } = byName.get(name)!
    expect(manifest).toMatchObject({
      repository: { type: "git", url: `git+${repo}.git`, directory: root.replaceAll("\\", "/") },
    })
  }
  expect(byName.get("@stateclause/compiler")!.manifest).toMatchObject({
    homepage: `${repo}#readme`,
    bugs: `${repo}/issues`,
  })
})

test("the compiler exposes declarations first and keeps each executable runtime path", () => {
  const manifest = byName.get("@stateclause/compiler")!.manifest
  for (const [entry, path] of Object.entries({
    ".": "index",
    "./browser": "browser",
    "./cli": "cli/main",
    "./lsp": "language/main",
    "./mcp": "mcp/main",
  })) {
    const target = manifest.exports?.[entry]
    expect(Object.keys(target ?? {})[0]).toBe("types")
    expect(target).toEqual({
      types: `./dist/${path}.d.mts`,
      import: `./dist/${path}.mjs`,
      default: `./dist/${path}.mjs`,
    })
  }
  expect(manifest.exports?.["./package.json"]).toBe("./package.json")
})

test("only the compiler and the private VS Code extension participate in Changesets", () => {
  const config = JSON.parse(readFileSync(".changeset/config.json", "utf8"))
  expect(config).toMatchObject({
    access: "public",
    baseBranch: "master",
    privatePackages: { version: true, tag: false },
  })
  const internal = []
  const compiler = byName.get("@stateclause/compiler")!.manifest
  expect(compiler.private).toBeUndefined()
  expect(compiler).toMatchObject({ license: "MIT", publishConfig: { access: "public" } })
  for (const { manifest } of packages) {
    if (manifest.name === "@stateclause/compiler") continue
    expect(manifest.private, manifest.name).toBe(true)
    if (manifest.name !== "stateclause") internal.push(manifest.name)
  }
  expect(config.ignore.toSorted()).toEqual(internal.toSorted())
})

test("production imports respect declared dependencies, public entries and host boundaries", () => {
  for (const pkg of packages) {
    const files = globSync("src/" + sourcePattern, { cwd: pkg.root })
    for (const name of files) {
      const file = resolve(pkg.root, name)
      for (const item of imports(readFileSync(file, "utf8"), file)) {
        if (!("id" in item)) throw new Error(`${file}: use an explicit import specifier`)
        verifyImport(pkg, file, item.id, item.typeOnly)
      }
    }
  }
})

test("policy rejects app imports, undeclared packages, private paths and Node in shared code", () => {
  const web = packages.find((pkg) => pkg.root.replaceAll("\\", "/") === "apps/web")
  const server = packages.find((pkg) => pkg.root.replaceAll("\\", "/") === "apps/server")
  const shared = packages.find((pkg) => pkg.root.replaceAll("\\", "/") === "packages/shared")
  if (!web || !server || !shared) throw new Error("Expected the web, server and shared workspaces")
  const app = {
    ...web,
    manifest: {
      ...web.manifest,
      dependencies: { ...web.manifest.dependencies, [server.manifest.name]: "workspace:*" },
    },
  }
  const contract = packages.find((pkg) => pkg.root.replaceAll("\\", "/") === "packages/contract")
  if (!contract) throw new Error("Expected the contract fixture")
  const coupled = {
    ...shared,
    manifest: { ...shared.manifest, dependencies: { [contract.manifest.name]: "workspace:*" } },
  }
  expect(() =>
    verifyImport(coupled, resolve(shared.root, "src/fixture.ts"), contract.manifest.name),
  ).toThrow(/shared cannot import/)
  const file = resolve(web.root, "src", "fixture.ts")
  expect(() => verifyImport(app, file, server.manifest.name)).toThrow(/apps cannot/)
  expect(byName.get("@stateclause/npm-example")?.manifest.exports?.["."]).toBe("./dist/index.mjs")
  const model = "../../../examples/models/basics/traffic-light.sc"
  expect(() => verifyImport(web, file, model + "?raw")).not.toThrow()
  expect(() => verifyImport(web, file, model)).toThrow(/relative import/)
  expect(() => verifyImport(web, file, "../../../examples/models/../packages/test.sc?raw")).toThrow(
    /relative import/,
  )
  expect(() => verifyImport(web, file, "@stateclause/npm-example")).not.toThrow()
  expect(() => verifyImport(web, file, "@stateclause/npm-example/src/index")).toThrow(
    /public export/,
  )
  expect(() => verifyImport(web, file, "vscode")).toThrow(/undeclared/)
  expect(() => verifyImport(web, file, "unlisted-module")).toThrow(/undeclared/)
  expect(() => verifyImport(web, file, contract.manifest.name + "/src/internal")).toThrow(
    /public export/,
  )
  expect(() => verifyImport(shared, resolve(shared.root, "src", "fixture.ts"), "node:fs")).toThrow(
    /Node builtins/,
  )
  expect(() => verifyImport(web, file, "../../../packages/shared/src/index.ts")).toThrow(
    /relative import/,
  )
  expect(() => verifyImport(web, file, contract.manifest.name)).not.toThrow()
})

test("import analysis distinguishes public re-exports, type references and computed imports", () => {
  expect(imports('export * from "x"; type T = import("y").T; import(name)', "fixture.ts")).toEqual([
    { id: "x", reExport: true, typeOnly: false },
    { id: "y", reExport: false, typeOnly: true },
    { computed: true },
  ])
})

test("workspace manifest dependency graph has no cycles", () => {
  const done = new Set<string>()
  function visit(name: string, parents: readonly string[]) {
    if (parents.includes(name))
      throw new Error(`Workspace cycle: ${[...parents, name].join(" -> ")}`)
    if (done.has(name)) return
    const pkg = byName.get(name)
    if (!pkg) return
    for (const dependency of Object.keys(pkg.manifest.dependencies ?? {})) {
      if (byName.has(dependency)) visit(dependency, [...parents, name])
    }
    done.add(name)
  }
  for (const name of byName.keys()) visit(name, [])
})

test("the dynamic Web entry and the view cannot bypass the playground boundary", () => {
  const web = packages.find((pkg) => pkg.root.replaceAll("\\", "/") === "apps/web")!
  const main = resolve(web.root, "src/main.ts")
  const panel = resolve(web.root, "src/emotion-playground/stimulus-panel.ts")
  const [entry] = imports('import("./emotion-playground/session.js")', main)
  if (!entry || "computed" in entry) throw new Error("expected literal dynamic import")
  expect(() => verifyImport(web, main, entry.id)).toThrow("use a public entry")
  expect(() => verifyImport(web, panel, "./session.js")).toThrow("cannot import")
  verifyImport(web, main, "./emotion-playground")
  verifyImport(web, panel, "./stimulus.js", true)
})
