import { createHash } from "node:crypto"
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve, dirname } from "node:path"
import { emitSource } from "../v6/emit.js"
import type { ModuleIR } from "../ir/model.js"

const xstate = "6.0.0-beta.14"
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n"
const hash = (value: string) => createHash("sha256").update(value).digest("hex")

function checkDirectory(path: string) {
  if (dirname(path) !== path) checkDirectory(dirname(path))
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error("Expected a real directory: " + path)
}

function read(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return undefined
  if (!stat.isFile() || stat.nlink !== 1)
    throw new Error("Expected an unlinked regular file: " + path)
  return readFileSync(path, "utf8")
}

export function writePackage(ir: ModuleIR, destination: string, name: string) {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) || name.length > 214)
    throw new Error("Invalid package name: " + name)
  const source = emitSource(ir)
  const root = resolve(destination)
  checkDirectory(join(root, "src"))
  const manifest = {
    name,
    version: "0.0.0",
    private: true,
    files: ["dist"],
    type: "module",
    scripts: { build: "tsc --noEmit && vp pack" },
    peerDependencies: { xstate },
    devDependencies: { xstate, "vite-plus": "1.10.0", typescript: "7.1.2" },
  }
  const files: Record<string, string> = {
    "package.json": json(manifest),
    "tsconfig.json": json({
      compilerOptions: { target: "ES2024", module: "NodeNext", strict: true, noEmit: true },
      include: ["src/index.ts"],
    }),
    "vite.config.ts": `export default {
  pack: {
    entry: ["src/index.ts"],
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
    "src/index.ts": source,
  }
  const stamp = ".stateclause.json"
  const hashes = Object.fromEntries(Object.entries(files).map(([file, text]) => [file, hash(text)]))
  const previous = read(join(root, stamp))
  const owned: Record<string, string> = previous ? JSON.parse(previous) : {}
  if (
    previous !== undefined &&
    (previous !== json(owned) ||
      Object.keys(owned).join() !== Object.keys(files).join() ||
      Object.values(owned).some((v) => !/^[a-f0-9]{64}$/.test(v)))
  )
    throw new Error("Invalid " + stamp)
  // Validate every destination before writing anything. Only vp pack manages exports.
  const pending = []
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file)
    let current = read(path)
    if (current !== undefined) {
      if (file === "package.json" && owned[file]) {
        const { exports, ...rest } = JSON.parse(current)
        if (exports) {
          current = json(rest)
          files[file] = json({ ...manifest, exports })
        }
      }
      if (hash(current) !== owned[file]) throw new Error("Refusing to overwrite " + path)
      if (current === text) continue
    }
    pending.push(file)
  }
  files[stamp] = json(hashes)
  if (previous !== files[stamp]) pending.push(stamp)
  mkdirSync(join(root, "src"), { recursive: true })
  for (const file of pending) writeFileSync(join(root, file), files[file]!)
}
