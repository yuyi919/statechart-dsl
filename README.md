# Statechart DSL × XState v5 Workspace

基于 [ts-workspace-template](https://github.com/yuyi919/ts-workspace-template)（Node 26 / pnpm 12 / Vite+）搭建的状态图脚本语言 Monorepo，包含 Langium 编译器子包、LSP Server、多模型 Fuzz Runner 与 Web 交互演示。

## 工作区结构

- `packages/statechart-compiler`（`@starter/statechart-compiler`）：Langium 4.5 语法、ScopeProvider、静态 Validator（穷尽性/保留字段/死锁/不可达/`facts` 环检测）、XState v5 + Mermaid 代码生成器、纯浏览器零 `eval` 运行时（`@starter/statechart-compiler/browser`）、`statechart-cli` / `statechart-lsp` 可执行入口，以及 OpenAI/MiniMax Fuzz Runner 与 Lanzer 模板。
- `packages/reasoner`（`@starter/reasoner`）：零外部依赖的纯 TypeScript 符号推理内核（Term / Unify / FactBase / ProofNode / ReasonerEngine），支撑多跳因果查询、来源追踪与情绪归因解释。
- `apps/web`（`@starter/web`）：Statechart Playground，内置 5 个由 `statechart-cli` 自动编译生成的样例（`traffic-light.sc`、`checkout-parallel.sc`、`order-flow.sc`、`risk-order.sc`、`emotion-intake.sc`——含情绪前置规则与 LLM 动态调规演示）并保留模板健康检查表单。
- `apps/server` / `packages/contract` / `packages/shared`：保留模板原有全栈契约与服务端基线。
- `.agents/skills/`：包含 [langium-dsl-engineering](.agents/skills/langium-dsl-engineering/SKILL.md)、[write-statechart](.agents/skills/write-statechart/SKILL.md)、[vite-plus-workflow](.agents/skills/vite-plus-workflow/SKILL.md) 与 [backlog-workflow](.agents/skills/backlog-workflow/SKILL.md)。

## 一键 Vite+ Task 编排

首次安装依赖（更新锁文件以纳入 Langium / XState catalog 依赖）：

```bash
pnpm install
```

常用一站式命令（均由 `vite.config.ts` 的 `run.tasks` 自动串联依赖图）：

| 命令                                         | 自动编排流程                                                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm run build`                             | `langium:generate` → 构建编译器与其他子包 → `apps/web` 编译全部 `.sc` → 打包 Web 与 Server           |
| `vp run build:full`                          | 忽略缓存的完整构建：子包 `vp pack` → `apps/web` 编译 `.sc` 并 `vp build` → `apps/server` 打包        |
| `vp run compile:statecharts`                 | 确保编译器子包构建完毕 → 批量编译 `apps/web/statecharts/*.sc` 到 `apps/web/src/generated/`           |
| `pnpm run test`                              | 自动构建工作区 → 运行全部 Vitest（含编译器、规则引擎、50 例 seeded fuzz、任务图与文档漂移校验）      |
| `pnpm run verify`                            | 一键串联 `build` → `vp check` + `vp test run` + `smoke:packages` → `smoke:production`                |
| `pnpm run dev`                               | 先构建子包并编译 `.sc` → 并行启动所有 `watch:workspace` 与 Web 开发服务器（`http://127.0.0.1:5173`） |
| `pnpm run lsp`                               | 通过 `--stdio` 启动 Langium LSP Server                                                               |
| `vp run fuzz:openai` / `vp run fuzz:minimax` | 自动构建编译器后调用 OpenAI 或 MiniMax 跑 validate → fix 闭环 Fuzzing                                |

`.sc` 语法速查与完整示例见 [docs/dsl-syntax.md](docs/dsl-syntax.md)；更多协作与构建约定见 [AGENTS.md](AGENTS.md)、[CONTRIBUTING.md](CONTRIBUTING.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)；TypeScript 7 的双版本共存约定见 [docs/typescript-7-upgrade.md](docs/typescript-7-upgrade.md)。
