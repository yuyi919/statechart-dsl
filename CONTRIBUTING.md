# 开发与验证

使用 `.node-version` 与 `packageManager` 固定环境。只维护一个 pnpm lockfile；CI 不修改源文件、不发布、不部署。

```sh
pnpm install --frozen-lockfile
pnpm run verify
```

- `verify` 在本地和 CI 走[同一任务图](docs/TASKS.md)，不发布也不部署。
- 静态检查从根运行 `vp check`，设置、格式及测试收集集中在根 Vite 配置；各包以自己的 `tsconfig.json` 继承 `tsconfig.base.json`。
- `test` 运行 Vitest 测试，并校验包的配置、依赖方向、循环、公开入口与 Node/共享源码边界。
- `build` 通过 `vp run -r build:unit` 按工作区依赖先构建共享包，再构建应用。浏览器用 `vp build`、Node 应用用 `vp pack`；共享包统一使用自身 Vite 配置中的 `pack`，默认 `unbundle: true` 并生成声明。
- `exports.enabled: true` 由 pack 更新清单；增删公开入口只改 `pack.entry`，重新 pack 后提交机器生成的清单差异。局部更新用 `pnpm run build:packages`。CI 复跑并检查清单无漂移，不手填产物路径。
- `test:packages` 在临时目录按清单复制制品、编译器资源与运行依赖，无工作区源码或链接。验证 JS、声明、推理查询、编译生成、浏览器打包与求值、CLI JSON、LSP 和 MCP。负例在临时副本逐项移除入口和指南，并注入间接 Node 内置依赖。
- `test:production` 把两份制品复制到无工作区、无依赖目录的临时位置，用真实 Node 进程验证 HTML、JS/CSS MIME、HTTP 正反例和关闭。
- `.gitattributes` 在 Windows 检出时也保留文本 LF；不复写 Vite+ 已有的 LF 默认值。LF 文件提交前保持 `pnpm exec vp fmt --check` 通过。
- 维护工作区流程时先读仓内 [Vite+ Skill](.agents/skills/vite-plus-workflow/SKILL.md)。确认 `vp` 的内置命令与命名任务，以及命令实际运行的包目录。
