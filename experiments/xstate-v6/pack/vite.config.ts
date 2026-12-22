export default {
  pack: {
    entry: ["src/index.ts", "src/rules.ts", "src/effect.ts"],
    platform: "neutral",
    target: "es2023",
    format: "esm",
    fixedExtension: true,
    unbundle: true,
    dts: true,
    exports: { enabled: true },
  },
}
