import { createHash } from "node:crypto"
import { lstatSync, readdirSync, mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import {
  checkDirectory,
  checkFile,
  compareOutput,
  readOutput,
  type Drift,
} from "./generated-files.js"
import { packageLayout } from "./package-layout.js"
import { emitSource } from "../v6/emit.js"
import type { ModuleIR } from "../ir/model.js"
import { readServiceBindings } from "./service-bindings.js"
import { packageErrorExport } from "../v6/rule-api.js"
import { emitPackageRules } from "../v6/rules.js"
import { effectRequirements } from "../v6/requirements.js"

const xstate = "6.0.0-beta.14"
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n"
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex")

const stamp = ".stateclause.json"
const effectSources = { effect: "src/effect.ts", rules: "src/rules.ts", core: "src/core.ts" }

function preparePackage(ir: ModuleIR, name: string, effectDirectory?: string) {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) || name.length > 214)
    throw new Error("Invalid package name: " + name)
  // The pure package never reads the bindings file or loads the adapter.
  const host =
    effectDirectory !== undefined
      ? readServiceBindings(effectDirectory, effectRequirements(ir), name)
      : undefined
  const sources: Record<string, string> = {}
  if (host) {
    const { core, rules, imports } = emitPackageRules(ir)
    sources["src/index.ts"] = emitSource(ir, { core: imports })
    sources[effectSources.effect] = emitSource(ir, { core: imports, services: host.bindings })
    sources[effectSources.rules] = rules
    sources[effectSources.core] = core
  } else {
    sources["src/index.ts"] = emitSource(ir) + packageErrorExport(ir)
  }
  // Vite+ emits one private core chunk in unbundle mode. Protect it like every public output.
  const entries = host ? ["index", "effect", "rules"] : ["index"]
  const outputs = [...entries, ...(host ? ["core"] : [])].flatMap((entry) => [
    "dist/" + entry + ".mjs",
    "dist/" + entry + ".d.mts",
  ])
  const packedExports = {
    ".": "./dist/index.mjs",
    ...(host ? { "./effect": "./dist/effect.mjs", "./rules": "./dist/rules.mjs" } : {}),
    "./package.json": "./package.json",
  }
  const optionalPeers = host
    ? { "@xstate/effect": "1.0.0-beta.6", effect: "4.2.1", ...host.peerDependencies }
    : {}
  const peerDependencies = { xstate, ...optionalPeers }
  const manifest = {
    name,
    version: "0.0.0",
    private: true,
    files: outputs,
    type: "module",
    scripts: { build: "tsc --noEmit && vp pack" },
    peerDependencies,
    ...(host
      ? {
          peerDependenciesMeta: Object.fromEntries(
            Object.keys(optionalPeers).map((peer) => [peer, { optional: true }]),
          ),
        }
      : {}),
    devDependencies: { ...peerDependencies, "vite-plus": "1.10.0", typescript: "7.1.2" },
  }
  const files: Record<string, string> = {
    "package.json": json(manifest),
    "tsconfig.json": json({
      compilerOptions: { target: "ES2024", module: "NodeNext", strict: true, noEmit: true },
      include: Object.keys(sources),
    }),
    "vite.config.ts": `import { lstatSync, readFileSync } from "node:fs"

const pkg = JSON.parse(readFileSync("package.json", "utf8"))
if (pkg.exports && JSON.stringify(pkg.exports) !== JSON.stringify(${JSON.stringify(packedExports)})) {
  throw new Error("Unexpected package exports")
}
const dist = lstatSync("dist", { throwIfNoEntry: false })
if (dist && !dist.isDirectory()) throw new Error("Expected a real dist directory")
for (const path of ${JSON.stringify(outputs)}) {
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (file && (!pkg.exports || !file.isFile() || file.nlink !== 1)) {
    throw new Error("Refusing to overwrite " + path)
  }
}

export default {
  pack: {
    clean: false,
    entry: ${JSON.stringify(entries.map((name) => "src/" + name + ".ts"))},
    platform: "neutral",
    target: "es2023",
    format: "esm",
    fixedExtension: true,
    unbundle: true,
    dts: true,
    exports: { enabled: true },
  },
}
`,
    ...sources,
  }
  for (const [file, source] of Object.entries(files)) {
    if (file.endsWith(".ts")) files[file] = packageLayout(source)
  }
  const hashes = Object.fromEntries(Object.entries(files).map(([file, text]) => [file, hash(text)]))
  const packedManifest = json({ ...manifest, exports: packedExports })
  return { files, outputs, packedExports, packedManifest, stampText: json(hashes) }
}

// Accept only a complete, canonical inventory. Never derive filesystem paths from its keys.
function inventory(text: string, names: string[]): Record<string, string> | undefined {
  let owned: Record<string, unknown>
  try {
    owned = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!owned || typeof owned !== "object" || Array.isArray(owned) || json(owned) !== text)
    return undefined
  const keys = Object.keys(owned)
  if (keys.length !== names.length) return undefined
  for (const [index, name] of names.entries()) {
    const digest = owned[name]
    if (keys[index] !== name || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest))
      return undefined
  }
  return owned as Record<string, string>
}

export function checkPackage(
  ir: ModuleIR,
  destination: string,
  name: string,
  effectDirectory?: string,
): Drift[] {
  const { files, packedManifest, stampText } = preparePackage(ir, name, effectDirectory)
  const root = resolve(destination)
  checkDirectory(join(root, "src"))
  const changes: Drift[] = []
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file)
    const current = readOutput(path)
    if (file === "package.json" && current?.equals(Buffer.from(packedManifest))) continue
    changes.push(...compareOutput(path, current, text))
  }
  const stampPath = join(root, stamp)
  const previous = readOutput(stampPath)
  changes.push(...compareOutput(stampPath, previous, stampText))

  // Switching from Effect to pure is the only way the package file set shrinks.
  if (effectDirectory === undefined && previous && !previous.equals(Buffer.from(stampText))) {
    const extra = Object.values(effectSources)
    const owned = inventory(previous.toString("utf8"), [...Object.keys(files), ...extra])
    if (owned) {
      for (const file of extra) {
        const path = join(root, file)
        const text = readOutput(path)
        if (text !== undefined)
          changes.push({ path, kind: hash(text) === owned[file] ? "orphan" : "modified" })
      }
    }
  }
  return changes
}

export function writePackage(
  ir: ModuleIR,
  destination: string,
  name: string,
  effectDirectory?: string,
) {
  const { files, outputs, packedExports, packedManifest, stampText } = preparePackage(
    ir,
    name,
    effectDirectory,
  )
  const root = resolve(destination)
  checkDirectory(join(root, "src"))
  const dist = join(root, "dist")
  checkDirectory(dist)
  const previous = readOutput(join(root, stamp))?.toString("utf8")
  const owned = previous === undefined ? {} : inventory(previous, Object.keys(files))
  if (!owned) throw new Error("Invalid " + stamp)
  // Validate every destination before writing anything. Only vp pack manages exports.
  let built = false
  const pending = []
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file)
    let current = readOutput(path)?.toString("utf8")
    if (current !== undefined) {
      if (file === "package.json" && owned[file]) {
        const { exports, ...rest } = JSON.parse(current)
        if (exports) {
          if (json(exports) !== json(packedExports)) throw new Error("Unexpected package exports")
          built = true
          current = json(rest)
          files[file] = packedManifest
        }
      }
      if (hash(current) !== owned[file]) throw new Error("Refusing to overwrite " + path)
      if (current === text) continue
    }
    pending.push(file)
  }
  if (!built && lstatSync(dist, { throwIfNoEntry: false }) && readdirSync(dist).length)
    throw new Error("Refusing to adopt nonempty dist directory: " + dist)
  for (const path of outputs) checkFile(join(root, path))
  files[stamp] = stampText
  if (previous !== files[stamp]) pending.push(stamp)
  mkdirSync(join(root, "src"), { recursive: true })
  for (const file of pending) writeFileSync(join(root, file), files[file]!)
}
