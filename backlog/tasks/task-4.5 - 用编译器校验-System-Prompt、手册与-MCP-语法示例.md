---
id: TASK-4.5
title: 用编译器校验 System Prompt、手册与 MCP 语法示例
status: In Progress
assignee: []
created_date: '2026-12-22T03:07:38Z'
updated_date: '2026-12-22T03:53:35Z'
labels:
  - docs
  - langium-ai
dependencies: []
references:
  - packages/statechart-compiler/prompts/statechart-system-prompt.md
  - docs/dsl-syntax.md
parent_task_id: TASK-4
priority: high
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Prompt 嵌套状态示例的 initial child 后有非法分号。对照 validator 澄清纯规则机器、普通机器、复合状态和 region 的 initial 条件。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 完整示例和补齐上下文的片段通过真实解析及校验，分号和漏写必要 initial 的反例失败
- [ ] #2 手册、Prompt 与 MCP 两种指南的规则一致，区分建议写法和语法硬约束，离线测试防止漂移
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 ADR 0004 为准，验证事实导出和物化路径反例、双端默认值、实际任务图与指南，再运行工作区 verify。TASK-4.5 本阶段仅同步兜底与相关示例。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
阶段 1C 已同步四策略兜底、initial、事件及保留名称，移除非法分号。实测手册完整示例、补齐的 Prompt sum 和嵌套状态通过，分号与缺 initial 两例各报 1 错。其余片段和 MCP 双指南持续一致性测试留阶段 2。
<!-- SECTION:NOTES:END -->
