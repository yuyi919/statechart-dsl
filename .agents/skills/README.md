# Skill 路由

## 通用工作流

以下五项随仓库提供，来源为 [workflow-skills 的 d65671d](https://github.com/yuyi919/workflow-skills/tree/d65671d258b87ed94f6599ae6c05f516d98d7d99/skills)。同步时保留各目录的许可与参考资料。项目约定见 [AGENTS.md](../../AGENTS.md)。

- **探索多个方案**时使用 [brainstorming](brainstorming/SKILL.md)，先明确场景和验收条件。
- **用户要求挑战已有方案**时使用 [grilling](grilling/SKILL.md)，先核实代码能回答的问题。
- **划分领域概念**时使用 [domain-modeling](domain-modeling/SKILL.md)，例如区分规则贡献、聚合结果与推理事实。

- **草稿、任务与归档**使用 [backlog-workflow](backlog-workflow/SKILL.md)。讨论与决策遵循[本仓记录分工](../../AGENTS.md#记录放在哪里)。
- **Vite+、工作区构建、迁移、CLI 或 CI**：先读 [vite-plus-workflow](vite-plus-workflow/SKILL.md)，按需读它的 [集成参考](vite-plus-workflow/references/integrations.md)。仓库固定工具版本与运行命令见 [CONTRIBUTING](../../CONTRIBUTING.md)；通用 Skill 里的升级或创建命令不替代本仓库的锁文件和本地配置。

## Effect

- **编写、重构或排查 Effect v4 实现**时使用 [effect-ts](effect-ts/SKILL.md)。先核对目标包的实际依赖版本。来源为 [workflow-skills 的 dcb1893](https://github.com/yuyi919/workflow-skills/tree/dcb1893668202b9cbf129e949e386ffd04e87d8a/skills/effect-ts)，保留原始 [MIT 许可](effect-ts/LICENSE)。

## 项目专用 Skill

- **提议、评审或实施 `.sc` 语法、保留字、上下文关键字、类型或运行时语义变更**时，先用 [dsl-syntax-evolution](dsl-syntax-evolution/SKILL.md) 核对提案、影响和验收范围。
- **本仓 StateClause 工程约定**（语法架构、ScopeProvider、Validator、XState 代码生成、LSP、Fuzzing/Lanzer）：先读 [langium-dsl-engineering](langium-dsl-engineering/SKILL.md)。
- **编写 `.sc` 模型**时使用可独立复制的 [StateClause 语言 Skill](../../skills/stateclause/SKILL.md)。修改仓内示例或测试语料时，另读 [write-statechart](write-statechart/SKILL.md) 的工作区约定。

## 上游 Langium AI Skill（`eclipse-langium/langium-ai`）

以下 7 个技能来自 [eclipse-langium/langium-ai v0.5.2 · `4f882ba`](https://github.com/eclipse-langium/langium-ai/tree/4f882ba664566a2a7805fd91e6af01afec8b8b8f/skills)，保留原始 [MIT 许可](lai-gen-language-skill/LICENSE)。本仓的 [LAI 兼容说明](lai/statechart.md)、项目 Skill 与 `AGENTS.md` 优先。

- **Langium 4.x 通用参考与排错**（`.langium` 语法、Scoping、Validation、LSP 特性、测试与多语言）：[langium](langium/SKILL.md)（按需查阅其 `references/` 目录）。
- **LAI CLI 工作流参考**（Descriptor / System Prompt / Eval 迭代闭环）：[lai](lai/SKILL.md)。
- **语言描述文件**手工维护 [statechart.descriptor.yml](../../packages/statechart-compiler/statechart.descriptor.yml)，可参考 [lai-gen-descriptor](lai-gen-descriptor/SKILL.md)。
- **提炼或更新独立语言 Skill** 时参考 [lai-gen-language-skill](lai-gen-language-skill/SKILL.md)，按[导出与验收约定](../../CONTRIBUTING.md#独立语言-skill)维护 `skills/stateclause/`。
- **系统提示词**按[本仓维护约定](../../CONTRIBUTING.md#系统提示词维护)日常手工增量更新，里程碑重蒸馏时参考 [lai-gen-sysprompt](lai-gen-sysprompt/SKILL.md)。
- **生成或扩展 DSL 评测套件（Evals）**：[lai-gen-evals](lai-gen-evals/SKILL.md)。
- **生成 Langium DSL MCP 服务**：[lai-gen-mcp](lai-gen-mcp/SKILL.md)。
