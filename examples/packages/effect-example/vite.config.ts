import { lstatSync, readFileSync } from "node:fs"

const pkg = JSON.parse(readFileSync("package.json", "utf8"))
if (
  pkg.exports && JSON.stringify(pkg.exports) !== JSON.stringify({
    ".":"./dist/index.mjs",
    "./effect":"./dist/effect.mjs",
    "./rules":"./dist/rules.mjs",
    "./package.json":"./package.json"
  })
) {
  throw new Error("Unexpected package exports")
}
const dist = lstatSync("dist", { throwIfNoEntry: false })
if (dist && !dist.isDirectory()) throw new Error("Expected a real dist directory")
for (
  const path of [
    "dist/index.mjs",
    "dist/index.d.mts",
    "dist/effect.mjs",
    "dist/effect.d.mts",
    "dist/rules.mjs",
    "dist/rules.d.mts",
    "dist/core.mjs",
    "dist/core.d.mts"
  ]
) {
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (file && (!pkg.exports || !file.isFile() || file.nlink !== 1)) {
    throw new Error("Refusing to overwrite " + path)
  }
}

export default {
  pack: {
    clean: false,
    entry: ["src/index.ts","src/effect.ts","src/rules.ts"],
    platform: "neutral",
    target: "es2023",
    format: "esm",
    fixedExtension: true,
    unbundle: true,
    dts: true,
    exports: { enabled: true },
  },
}
