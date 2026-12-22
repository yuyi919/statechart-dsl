---
id: TASK-4
title: 引入 Langium AI 技能集与面向 Agent 的确定性 DSL 工具链（CLI JSON / MCP / Eval）
status: Done
assignee:
  - '@codex'
created_date: '2026-12-21T10:22:29Z'
updated_date: '2026-12-22T04:22:17Z'
labels:
  - langium-ai
  - agent-tooling
  - mcp
  - cli
  - evals
dependencies: []
priority: high
ordinal: 7000
field_updated_at:
  status: '2026-12-21T11:16:27.456Z'
  content: '2026-12-21T11:16:27.456Z'
workflow_history:
  - at: '2026-12-21T10:22:29Z'
    status: To Do
  - at: '2026-12-21T11:16:27Z'
    from: To Do
    status: In Progress
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
一句话目标：为外部 Coding Agent 与 LLM 用户打好确定性基础，引入 eclipse-langium/langium-ai 技能与工具链，让 Agent 可以通过结构化 CLI、MCP Server、统一 Descriptor/System Prompt 与自动化 Eval 确定性地校验、查询、求值并迭代 .sc 规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 引入 eclipse-langium/langium-ai 官方 Skills（langium / lai / lai-gen-*）并与现有 .agents/skills/ 梳理职责分工
- [x] #2 statechart-cli 提供面向 Agent 的结构化 JSON 子命令（validate --json / outline --json / eval --json）
- [x] #3 基于 langium-ai-tools 与 langium-ai-mcp 建立 statechart.descriptor.yml、自动化 *.eval.ts、语法覆盖率分析及 statechart-mcp 服务
- [x] #4 工作区 pnpm run verify 全部通过且 docs/dsl-syntax.md 与生成 System Prompt 保持一致
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
依次验证 TASK-4.4 至 4.7，最后执行 pnpm run verify，分列上游 CLI 与本地离线结果。

复核 match 目标、类型及默认值，先写变异反例，改为稳定断言编号并拒绝重复输入，再跑离线参考及全量 verify。

复查制品中 full-manual 错返 Prompt 的问题；隔离 stdio 对比两种指南原文，分别移除资源并断言显式错误；验证 pack、watch、verify 和生成漂移。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
All three subtasks (TASK-4.1, TASK-4.2, TASK-4.3) are implemented and unit-tested. Keeping TASK-4 In Progress until AC #4 (pnpm run verify) is executed locally on Node 26 / pnpm 12.

复查 e7f6732 时 verify 14/14、原测试 48/48、离线参考 5/5。TASK-4.4 至 4.7 跟踪真实兼容性、文档、覆盖与评分缺口。原 MCP 为自建实现，验收时说明与上游参考的差异。test 分支另有 TASK-6 红灯，不能沿用此前结果关闭。

Node 26.15.0、pnpm 12.29.0 冻结安装通过。verify 14/14，测试 91/91，离线参考 5/5；MCP 双指南与源文件一致。

合入 8a601db 后复查 TASK-4.7，新增 11 项回归，verify 14/14，107/107，参考 5/5。

制品回归 cbda47f：隔离 stdio 新断言先复现 full-manual 错返 Prompt，修复后两种格式与各自原文逐字一致，分别移走文件仅对应请求返回 isError。Linux verify 14/14（107 项测试），watch:workspace 修改与还原手册均重建并逐字匹配，生成漂移检查通过。本轮 Windows 待 CI。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
完成 TASK-4.4 至 4.7。上游 LAI 0.5.2 schema 通过、路径校验仍因数组失败，保留 validators 并用本地测试覆盖。使用官方开发分析器，生产 MCP 仍为自研 stdio 实现，未调用在线模型。

复核通过，覆盖分支目标互换、声明漂移和重复行为断言。

编译器 pack 监听并输出手册，MCP 缺失资源时显式报错，双指南隔离验收通过。
<!-- SECTION:FINAL_SUMMARY:END -->
