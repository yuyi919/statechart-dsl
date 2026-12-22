# Statechart DSL × XState v5 Workspace

基于 [ts-workspace-template](https://github.com/yuyi919/ts-workspace-template)（Node 26 / pnpm 12 / Vite+）搭建的状态图脚本语言 Monorepo，包含 Langium 编译器子包、LSP Server、MCP Server、多模型 Fuzz/Eval Runner 与 Web 交互演示。

## 工作区结构

- `packages/statechart-compiler`（`@starter/statechart-compiler`）：Langium 4.5 语法、ScopeProvider、静态 Validator（穷尽性/保留字段/死锁/不可达/`facts` 环检测）、XState v5 + Mermaid 代码生成器、纯浏览器零 `eval` 运行时（`@starter/statechart-compiler/browser`）、`statechart-cli` / `statechart-lsp` / `statechart-mcp` 可执行入口、`statechart.descriptor.yml`、`prompts/statechart-system-prompt.md`、`evals/` 评测套件，以及 OpenAI/MiniMax Fuzz Runner 与 Lanzer 模板。
- `packages/reasoner`（`@starter/reasoner`）：零外部依赖的纯 TypeScript 符号推理内核（Term / Unify / FactBase / ProofNode / ReasonerEngine），支撑多跳因果查询、来源追踪与情绪归因解释。
- `apps/web`（`@starter/web`）：Statechart Playground，内置 5 个由 `statechart-cli` 自动编译生成的样例（`traffic-light.sc`、`checkout-parallel.sc`、`order-flow.sc`、`risk-order.sc`、`emotion-intake.sc`——含情绪前置规则与 LLM 动态调规演示）并保留模板健康检查表单。
- `apps/server` / `packages/contract` / `packages/shared`：保留模板原有全栈契约与服务端基线。
- `.agents/skills/`：包含本仓 Skill 与同步自 `eclipse-langium/langium-ai` 的 6 个 Langium/LAI Skill，统一路由见 [.agents/skills/README.md](.agents/skills/README.md)。

## 一键 Vite+ Task 编排

在仓库根目录使用 Node.js `>=26.15 <27`（[.node-version](.node-version) 固定为 `26.15.0`）和 `pnpm@12.29.0`。首次使用先按锁文件安装依赖并构建工作区。

```bash
pnpm install --frozen-lockfile
pnpm run build
```

常用一站式命令（均由 `vite.config.ts` 的 `run.tasks` 自动串联依赖图）：

| 命令                                         | 自动编排流程                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run build`                             | `langium:generate` → 构建编译器与其他子包 → `apps/web` 编译全部 `.sc` → 打包 Web 与 Server                                                        |
| `vp run build:full`                          | 忽略缓存的完整构建：子包 `vp pack` → `apps/web` 编译 `.sc` 并 `vp build` → `apps/server` 打包                                                     |
| `vp run compile:statecharts`                 | 确保编译器子包构建完毕 → 批量编译 `apps/web/statecharts/*.sc` 到 `apps/web/src/generated/`                                                        |
| `pnpm run test`                              | 自动构建工作区 → 运行全部 Vitest（含编译器、规则引擎、MCP、Eval 基线、语法覆盖率与文档漂移校验）                                                  |
| `pnpm run verify`                            | 一键串联 `build` → `vp check` + `vp test run` + `smoke:packages` → `smoke:production`                                                             |
| `pnpm run dev`                               | 先构建子包并编译 `.sc` → 并行启动所有 `watch:workspace` 与 Web 开发服务器（`http://127.0.0.1:5173`）                                              |
| `pnpm run lsp`                               | 通过 `--stdio` 启动 Langium LSP Server                                                                                                            |
| `pnpm run mcp`                               | 通过 stdio 启动零外部依赖的 `statechart-mcp`（暴露 `validate_sc` / `outline_sc` / `eval_sc_ruleset` / `compile_mermaid` / `get_sc_syntax_guide`） |
| `vp run fuzz:openai` / `vp run fuzz:minimax` | 自动构建编译器后调用 OpenAI 或 MiniMax 跑 validate → fix 闭环 Fuzzing                                                                             |

## 从仓库根目录运行 CLI

完成上面的构建后，可直接复制以下 Bash 命令，无需全局安装 `statechart-cli`。

```bash
node packages/statechart-compiler/dist/cli/main.mjs check apps/web/statecharts/traffic-light.sc
node packages/statechart-compiler/dist/cli/main.mjs generate apps/web/statecharts/traffic-light.sc -d dist/example --mermaid --impl
node packages/statechart-compiler/dist/cli/main.mjs validate apps/web/statecharts/emotion-intake.sc --json
node packages/statechart-compiler/dist/cli/main.mjs outline apps/web/statecharts/checkout-parallel.sc --json
node packages/statechart-compiler/dist/cli/main.mjs eval apps/web/statecharts/emotion-intake.sc -r arousalDelta -i '{"context":{"trust":35,"fatigue":40},"event":{"type":"STIMULUS","kind":"insult","intensity":80}}' --json
node packages/statechart-compiler/dist/cli/main.mjs coverage apps/web/statecharts packages/statechart-compiler/examples --json
```

- `check <file>` 解析并静态校验，不生成文件。`generate <file> -d <outDir> --mermaid --impl` 输出 XState TypeScript、Mermaid 图和实现骨架，已有的 `.impl.ts` 会保留。
- `validate` 返回诊断，`outline` 列出顶层状态及类型。普通叶状态为 `atomic`，含子状态的普通状态为 `compound`，并行和终态分别为 `parallel` 和 `final`。
- `eval -i` 接受 JSON 或 `@input.json`。顶层仅允许 `context`、`event` 两个可选对象。脚本里的 `ctx.trust` 对应输入的 `context.trust`。省略 `-r` 会求值全部规则集。
- `coverage` 分开统计两种一元非写法。`!` 命中 `RuleUnaryBang`，`not` 命中 `RuleUnaryNot`。

## 面向 AI Agent 的确定性工具链

- **MCP Server（stdio）**：构建后在 Claude Code / Cursor / Gemini CLI 等 MCP 客户端中配置 `node packages/statechart-compiler/dist/mcp/main.mjs` 即可调用 5 个确定性工具。
- **Descriptor / System Prompt / Eval 套件**：语言描述位于 [statechart.descriptor.yml](packages/statechart-compiler/statechart.descriptor.yml)，对齐 System Prompt 位于 [statechart-system-prompt.md](packages/statechart-compiler/prompts/statechart-system-prompt.md)；运行 `vpx packages/statechart-compiler/evals/run-evals.ts`（默认 `--mode=reference` 离线基线；设置 `OPENAI_API_KEY` 后可加 `--mode=llm` 评测模型一次通过率）。

`.sc` 语法速查与完整示例见 [docs/dsl-syntax.md](docs/dsl-syntax.md)；更多协作与构建约定见 [AGENTS.md](AGENTS.md)、[CONTRIBUTING.md](CONTRIBUTING.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)；TypeScript 7 的双版本共存约定见 [docs/typescript-7-upgrade.md](docs/typescript-7-upgrade.md)。
