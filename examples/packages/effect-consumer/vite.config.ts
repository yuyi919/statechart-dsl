import { defineConfig } from "vite-plus"

export default defineConfig({
  pack: {
    entry: ["src/bindings.ts"],
    platform: "neutral",
    target: "es2023",
    format: "esm",
    fixedExtension: true,
    unbundle: true,
    dts: true,
    exports: { enabled: true },
  },
  run: {
    tasks: {
      "emit:checkout": {
        command:
          "statechart-cli emit-pkg ../../models/effect-checkout -d ../effect-example --name @stateclause/effect-example --effect",
        dependsOn: ["@stateclause/effect-services#build:unit"],
        cache: false,
      },
      "build:unit": {
        command: "pnpm --dir ../effect-example run build && vp pack && tsc --noEmit",
        dependsOn: ["emit:checkout"],
        cache: false,
      },
      demo: {
        command: "node src/checkout.ts",
        dependsOn: ["build:unit"],
        cache: false,
      },
    },
  },
})
