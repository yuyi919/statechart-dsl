# Skill 路由

检出即可使用，无需重装。Git 保存全部副本，`npx skills` 只将 workflow-skills 十一项写入 [skills-lock.json](../../skills-lock.json)。七项 Langium AI 本地副本和三项项目技能在 CLI 中显示为 `untracked`。本仓流程以 [AGENTS.md](../../AGENTS.md) 和[审查规则](../../docs/REVIEW.md)为准。

## 通用工作流 · [yuyi919/workflow-skills](https://github.com/yuyi919/workflow-skills)

- **查询或维护任务记录**时使用 [backlog-workflow](backlog-workflow/SKILL.md)，包括草稿、任务分派、状态变更与验收核销。只读查重可用 [inspect.mjs](backlog-workflow/scripts/inspect.mjs) 核对已有 Issue 引用。讨论与决策遵循[本仓记录分工](../../AGENTS.md#记录放在哪里)。
- **维护外部技能**时使用 [project-skills-update](project-skills-update/SKILL.md)，核对来源、锁记录和本地修改。日常调用技能时跳过。具体命令见[检查与更新](#检查与更新-workflow-skills)。
- **只读理解实现、判断代码归属或追溯设计理由**时使用 [codebase-exploration](codebase-exploration/SKILL.md)。先查调用链、提交与 ADR，需查历史任务时再用 Backlog。
- **评估跨模块或契约改动**时使用 [change-impact](change-impact/SKILL.md)，追踪生成物、宿主和隐式消费方。语言变更仍按[项目清单](dsl-syntax-evolution/SKILL.md#示例同步清单)核对示例。
- **首次使用盲测与独立复验**默认跳过。用户明确要求时启用 [user-validation](user-validation/SKILL.md)。在关键节点，Agent 也可自行判断是否需要独立试用，例如新用户能否仅凭 CLI 帮助完成首次建模，或能否仅凭诊断修复旧语法。常规构建、PR 审查和已知步骤回归不触发。用[场景模板](user-validation/references/scenario.md)记录隔离条件与协助时点。
- **探索多个方案**时使用 [brainstorming](brainstorming/SKILL.md)，先明确场景和验收条件。
- **用户要求挑战已有方案**时使用 [grilling](grilling/SKILL.md)，先核实代码能回答的问题。
- **设计、拆分或评审源码边界**时使用 [module-boundaries](module-boundaries/SKILL.md)，读取[本仓调优](../module-boundaries/profile.md)和[源码分层](../../docs/ARCHITECTURE.md#源码分层)。首次接入其他仓库参考[校准指南](module-boundaries/references/calibration-guide.md)和[五类反例](module-boundaries/references/archetypes.md)。
- **划分领域概念**时使用 [domain-modeling](domain-modeling/SKILL.md)，例如区分规则贡献、聚合结果与推理事实。
- **Vite+、工作区构建、迁移、CLI 或 CI** 先读 [vite-plus-workflow](vite-plus-workflow/SKILL.md)，按需查阅[集成参考](vite-plus-workflow/references/integrations.md)。工具版本与本地命令见 [CONTRIBUTING](../../CONTRIBUTING.md)。
- **编写、重构或排查 Effect v4 实现**时使用 [effect-ts](effect-ts/SKILL.md)，先核对目标包的实际依赖版本。

## 项目专用 Skill

以下三项由本仓维护。独立发行的 `skills/stateclause/` 另按[导出与验收约定](../../CONTRIBUTING.md#独立语言-skill)维护。

- **提议、评审或实施 `.sc` 语法、保留字、上下文关键字、类型或运行时语义变更**时，先用 [dsl-syntax-evolution](dsl-syntax-evolution/SKILL.md) 核对提案、影响和验收范围。
- **StateClause 的 Langium 工程约定**涵盖文法、作用域、校验、跨文件符号、LSP 与 VS Code 验收，先读 [langium-dsl-engineering](langium-dsl-engineering/SKILL.md)。
- **编写 `.sc` 模型**时使用可独立复制的 [StateClause 语言 Skill](../../skills/stateclause/SKILL.md)。修改仓内示例或测试语料时，另读 [write-statechart](write-statechart/SKILL.md) 的工作区约定。

## Langium AI 本地副本

以下七项随仓库保留为 vendor 副本，来源为 [eclipse-langium/langium-ai v0.5.2 · `4f882ba`](https://github.com/eclipse-langium/langium-ai/tree/4f882ba664566a2a7805fd91e6af01afec8b8b8f/skills)，共用[上游 MIT 许可](lai-gen-language-skill/LICENSE)。先读 [LAI 兼容说明](langium-dsl-engineering/references/lai-statechart.md)。

本仓将 `lai` 一处、`lai-gen-descriptor` 三处的 `langium_config` 修正为 `langiumConfig`。比较新版时保留两者及 `lai-gen-evals` 的兼容说明链接和上述许可。等上游修正键名或决定由自有 fork 承载这些差异后，再评估纳入锁文件。

- **Langium 4.x 通用参考与排错**（`.langium` 语法、Scoping、Validation、LSP 特性、测试与多语言）：[langium](langium/SKILL.md)（按需查阅其 `references/` 目录）。
- **LAI CLI 工作流参考**（Descriptor / System Prompt / Eval 迭代闭环）：[lai](lai/SKILL.md)。
- **语言描述文件**手工维护 [statechart.descriptor.yml](../../packages/statechart-compiler/statechart.descriptor.yml)，可参考 [lai-gen-descriptor](lai-gen-descriptor/SKILL.md)。
- **提炼或更新独立语言 Skill** 时参考 [lai-gen-language-skill](lai-gen-language-skill/SKILL.md)，按[导出与验收约定](../../CONTRIBUTING.md#独立语言-skill)维护 `skills/stateclause/`。
- **系统提示词**按[本仓维护约定](../../CONTRIBUTING.md#系统提示词维护)日常手工增量更新，里程碑重蒸馏时参考 [lai-gen-sysprompt](lai-gen-sysprompt/SKILL.md)。
- **生成或扩展 DSL 评测套件（Evals）**：[lai-gen-evals](lai-gen-evals/SKILL.md)。
- **生成 Langium DSL MCP 服务**：[lai-gen-mcp](lai-gen-mcp/SKILL.md)。

## 检查与更新 workflow-skills

先在独立临时副本核对名称、来源、`ref`（如有）、本地差异和许可。只选已进上游默认分支清单的技能。检查结果为空时复核查询范围，不能据此判断已是最新。

```sh
npx skills list -p --json
npx skills add yuyi919/workflow-skills --list
npx skills check backlog-workflow -p --source yuyi919/workflow-skills
npx skills check -p --source yuyi919/workflow-skills
```

[`module-boundaries`](https://github.com/yuyi919/workflow-skills/tree/main/skills/module-boundaries) 已随上游 `main` 正式发布，本仓固定到已审阅的完整提交。`skills check` 只检查锁定的 `ref`。升级时先审阅候选提交的脚本和许可差异，将 `SHA` 设为该提交的完整哈希，再执行下列命令。

```sh
npx skills add "https://github.com/yuyi919/workflow-skills/tree/$SHA/skills/module-boundaries" -p -a codex --skill module-boundaries --copy --no-gitignore -y
npx skills check module-boundaries -p --source yuyi919/workflow-skills --json
```

核对锁中的 `ref` 和 `commit` 均等于 `SHA`，`computedHash` 与检查返回的 `hash` 一致。技能目录原样保留[上游 MIT 许可](module-boundaries/LICENSE)，原有 StateClause 贡献者署名见[本仓 MIT 许可](../../LICENSE)。保留[本仓调优](../module-boundaries/profile.md)、[配置](../module-boundaries/boundaries.config.json)和[基线](../module-boundaries/baseline.json)，运行 `pnpm exec vp run audit:boundaries` 复核新增和过期项。

需要机器核对时，将 `check --json` 结果交给[只读检查脚本](project-skills-update/scripts/check.mjs)，两端指定相同的来源和技能名。即使 `module-boundaries` 显示 `up_to_date`，脚本仍会因固定版本报告 `explicitRef: true` 并以 1 退出。按上文人工核对提交和摘要，同时确认 `modified: false`。详见[命令与返回值](project-skills-update/references/cli.md)。

确认临时副本的差异后再在工作分支执行对应命令。以单项操作为例，二选一。

- 已有记录时用 `npx skills update backlog-workflow -p --source yuyi919/workflow-skills -y`。
- 首次引入时用 `npx skills add yuyi919/workflow-skills -p -a codex --skill backlog-workflow --copy --no-gitignore -y`。

用 `git status --short --untracked-files=all` 核对改动范围。可在空目录只放锁文件，用 `npx skills install -a codex --frozen-lockfile` 还原上游副本。运行 `pnpm run verify` 后一并提交所选技能的完整目录（含许可、脚本和参考资料）与 CLI 生成的锁文件。
