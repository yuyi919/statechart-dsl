# 工程协作约定

StateClause 是使用 Node 26 和 pnpm 12 的 TypeScript 状态图语言工作区。版本以 `.node-version` 和 `package.json` 为准。使用 `pnpm install --frozen-lockfile` 和项目本地 `pnpm exec vp`；下方 Vite+ 通用说明不覆盖本仓约定。

日常问答、查阅分析、临时讨论、单独跑测试或只读评审，若无需查询任务记录，跳过[任务工作流](.agents/skills/backlog-workflow/SKILL.md)。问答和只读评审不改记录。正式规划、修复或任务交接前即使无编号也先查重。有编号先查看，复用匹配任务，开工时记录实施与验证计划。交付前回读 `backlog task view TASK-N --plain`，核对生成物差异，报告编号、状态、实测与未完成项。CLI 失败时说明未同步项，未完成的任务保持开放。

## 记录放在哪里

- `backlog/drafts/` 存待裁定问题、探索想法和审查暂缓项。
- `backlog/tasks/` 存已立项的执行计划、验收标准、实测证据和交付总结。交付后保留记录，按需归档。
- [docs/discussions/](docs/discussions/README.md) 存开放讨论和备选方案对比，不作为正式契约。
- [docs/adr/](docs/adr/0000-template.md) 存语言与架构提案及正式决策。`docs/*.md` 面向用户和维护者，按已采纳的决定维护长期手册。

所有 Backlog 记录仅用 CLI 写入，禁止手改。下文的 `backlog` 指在仓库根运行 `pnpm --silent dlx backlog.md@1.57.4`，不属于安装或构建步骤。长期讨论与决策统一放在 `docs/discussions/` 和 `docs/adr/`，不启用通用 `backlog-workflow` 中的 `backlog/docs/` 或 `backlog/decisions/`。

## 审查发现与暂缓处理

开发或审查发现可能需要维护者裁定、当前有可行绕法的问题，必须先按[审查规则](docs/REVIEW.md#待裁定问题)查重、用 Backlog CLI 登记或复用草稿并回读，才能暂缓。审查报告和最终交付都要逐项说明草稿编号、影响、已验证的绕法和待裁定事项。只读审查者负责报告，由主代理登记并补齐编号。未登记、绕法未验证或影响本次验收时，不得按已解决或无阻塞交付。

## 按任务阅读

| 改动 | 先读 |
| --- | --- |
| 探索方案、检验假设或校准领域术语 | 按[工作流路由](.agents/skills/README.md)选择 brainstorming、grilling 或 domain-modeling |
| 维护技能、只读调研或评估跨模块影响 | 按[工作流路由](.agents/skills/README.md)选用 project-skills-update、codebase-exploration 或 change-impact |
| 首次使用盲测或独立复验 | 仅在用户明确要求，或关键节点确需验证使用者能否独立完成任务时，启用 [user-validation](.agents/skills/user-validation/SKILL.md) |
| 起步、端口、包名与命令 | [README](README.md) |
| 构建、测试、隔离产物验证、维护提示词 | [开发与验证](CONTRIBUTING.md) 和[生成物与手工资产](CONTRIBUTING.md#生成物与手工资产)，禁止手改生成物 |
| 设计、新增、移动或拆分源码模块，提取复用逻辑、调整依赖或评审结构 | 先用 [module-boundaries](.agents/skills/module-boundaries/SKILL.md) 与[本地调优](.agents/module-boundaries/profile.md)明确归属、纯函数与副作用的边界，遵守[源码分层](docs/ARCHITECTURE.md#源码分层) |
| 跨包边界、增包、共享包导出或记录架构取舍 | [架构](docs/ARCHITECTURE.md) 和 [ADR 0002](docs/adr/0002-packed-shared-packages.md)，取舍见[讨论记录](docs/discussions/README.md)和相关 ADR |
| 提议、评审或实施 `.sc` 语法、保留字、上下文词、类型或语义变更 | [dsl-syntax-evolution](.agents/skills/dsl-syntax-evolution/SKILL.md)，实施前先写[短提案](docs/adr/0000-template.md) |
| Langium 工程、编译、LSP、`.sc` 示例或 AI 工具链 | [Skill 路由](.agents/skills/README.md) 和 [DSL 语法手册](docs/DSL-SYNTAX.md) |
| Vite+、锁文件、任务编排、CI | [Vite+ Skill](.agents/skills/vite-plus-workflow/SKILL.md) 和 [任务图](docs/TASKS.md) |
| 查询、创建、认领、分派、交接或核销内部任务 | [Backlog.md Skill](.agents/skills/backlog-workflow/SKILL.md) |
| 分诊 GitHub Issue 或审查 PR | [外环检查规则](docs/REVIEW.md)，关联或新建 GitHub Issue 前取得维护者确认 |

## 静态约定

- 每个工作区保留独立 `tsconfig.json`，按宿主区分 Node、DOM 与纯源码。跨包只用声明过的 `workspace:*` 和公开入口；不深导入、不跨包相对导入、不成环。HTTP 契约归 `packages/contract`，纯工具归 `packages/shared`，I/O 由应用持有。
- Web 用 `vp build`，Node 应用用 `vp pack`；共享包统一用自身配置的 `pack`，默认 `unbundle: true`。通用库用 `exports.enabled` 生成出口。编译器按平台显式维护公开子路径，见架构文档。
- 从干净检出或变更构建、入口时，交接前运行 `pnpm run verify`。单独改包出口可先跑 `pnpm run build:packages`，核对并提交预期的生成清单差异。修复先写可复现的失败用例；构建变更用隔离的实际产物验收。
- 多 Agent 使用独立 worktree，不碰别人未提交的修改；不在本文件记动态任务或进度。只使用合成数据，不写凭据；未经授权不推送主分支、不部署、不发布。
- 交接说明改动、实际运行的验证及结果、未验证项。架构改动附候选、实证和回滚条件。

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

<!-- BACKLOG.MD GUIDELINES START -->
<!-- backlog.md-instructions-version: 1.57.4 -->
<CRITICAL_INSTRUCTION>

## Backlog.md Workflow

This project uses Backlog.md for task and project management.

**At the beginning of each conversation in this project, run `backlog instructions overview` before answering or taking action. Re-read it only if you have not read it yet in the current conversation.**

Use the overview to decide whether to search, read, create, or update Backlog tasks.

Before task lifecycle actions, read the matching detailed guide:
- `backlog instructions task-creation` before creating or splitting tasks
- `backlog instructions task-execution` before planning, changing status or assignee, adding a plan or implementation notes, or implementing task work
- `backlog instructions task-finalization` before checking acceptance criteria, writing final summaries, or moving tasks to terminal statuses

Use `backlog <command> --help` before running unfamiliar commands. Help shows options, fields, and examples.

Do not edit Backlog task, draft, document, decision, or milestone markdown files directly. Use the `backlog` CLI so metadata, relationships, and history stay consistent.

</CRITICAL_INSTRUCTION>
<!-- BACKLOG.MD GUIDELINES END -->
