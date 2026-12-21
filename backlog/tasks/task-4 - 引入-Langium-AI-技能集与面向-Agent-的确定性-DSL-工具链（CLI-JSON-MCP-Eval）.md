---
id: TASK-4
title: 引入 Langium AI 技能集与面向 Agent 的确定性 DSL 工具链（CLI JSON / MCP / Eval）
status: To Do
assignee: []
created_date: '2026-12-21T10:22:29Z'
labels:
  - langium-ai
  - agent-tooling
  - mcp
  - cli
  - evals
dependencies: []
priority: high
ordinal: 7000
workflow_history:
  - at: '2026-12-21T10:22:29Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
一句话目标：为外部 Coding Agent 与 LLM 用户打好确定性基础，引入 eclipse-langium/langium-ai 技能与工具链，让 Agent 可以通过结构化 CLI、MCP Server、统一 Descriptor/System Prompt 与自动化 Eval 确定性地校验、查询、求值并迭代 .sc 规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 引入 eclipse-langium/langium-ai 官方 Skills（langium / lai / lai-gen-*）并与现有 .agents/skills/ 梳理职责分工
- [ ] #2 statechart-cli 提供面向 Agent 的结构化 JSON 子命令（validate --json / outline --json / eval --json）
- [ ] #3 基于 langium-ai-tools 与 langium-ai-mcp 建立 statechart.descriptor.yml、自动化 *.eval.ts、语法覆盖率分析及 statechart-mcp 服务
- [ ] #4 工作区 pnpm run verify 全部通过且 docs/dsl-syntax.md 与生成 System Prompt 保持一致
<!-- AC:END -->
